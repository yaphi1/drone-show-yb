"use client";

import { useEffect, useState } from "react";
import type { ShowClock } from "./showClock";
import styles from "./TimelineControls.module.css";

/**
 * A debugging aid for jumping around the show without watching it from the start. Hidden until
 * the "t" key is pressed, so it never shows during a real run. The space bar plays and pauses the
 * show whether or not the panel is showing.
 */
export function TimelineControls({ clock }: { clock: ShowClock }) {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      const isShortcut = event.metaKey || event.ctrlKey || event.altKey;
      if (event.repeat || isShortcut) {
        return;
      }
      if (event.key.toLowerCase() === "t") {
        setIsVisible((wasVisible) => !wasVisible);
      } else if (event.key === " ") {
        // Stops a focused Play button from also toggling, and the page from scrolling.
        event.preventDefault();
        clock.setPlaying(!clock.isPlaying);
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [clock]);

  return isVisible && <TimelinePanel clock={clock} />;
}

function TimelinePanel({ clock }: { clock: ShowClock }) {
  const [time, setTime] = useState(clock.time);
  const [end, setEnd] = useState(clock.end);
  const [isPlaying, setIsPlaying] = useState(clock.isPlaying);

  // The show ticks the clock inside the canvas and the space bar pauses it from outside this
  // panel, so follow it every animation frame.
  useEffect(() => {
    let frame = requestAnimationFrame(function followClock() {
      setTime(clock.time);
      setEnd(clock.end);
      setIsPlaying(clock.isPlaying);
      frame = requestAnimationFrame(followClock);
    });
    return () => cancelAnimationFrame(frame);
  }, [clock]);

  // The show keeps running past the end so the propellers keep spinning, but nothing else changes.
  const shownTime = Math.min(time, end);

  const togglePlaying = () => clock.setPlaying(!clock.isPlaying);

  return (
    <div className={styles.panel}>
      <button type="button" className={styles.playButton} onClick={togglePlaying}>
        {isPlaying ? "Pause" : "Play"}
      </button>
      <input
        type="range"
        className={styles.scrubber}
        aria-label="Show time"
        min={0}
        max={end}
        step={0.01}
        value={shownTime}
        onChange={(event) => clock.seek(event.target.valueAsNumber)}
        onPointerDown={() => clock.setScrubbing(true)}
        onPointerUp={() => clock.setScrubbing(false)}
        onPointerCancel={() => clock.setScrubbing(false)}
      />
      <span className={styles.time}>
        {shownTime.toFixed(2)} / {end.toFixed(2)} s
      </span>
    </div>
  );
}
