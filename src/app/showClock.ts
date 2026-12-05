/**
 * The show's time, shared between the show inside the canvas, which reads it every frame, and the
 * timeline controls outside it, which pause and seek it. A plain object rather than React state,
 * so ticking it every frame doesn't re-render anything.
 */
export class ShowClock {
  /** Seconds since the show started. */
  time = 0;
  /** When the show's last motion ends: the formation is complete. Unknown until the show loads. */
  end = 0;
  isPlaying = true;
  /** While the scrubber is held, the time follows it and doesn't also advance on its own. */
  isScrubbing = false;

  /** Moves the time forward by one frame, unless paused or held, and returns it. */
  tick(delta: number) {
    if (this.isPlaying && !this.isScrubbing) {
      this.time += delta;
    }
    return this.time;
  }

  seek(time: number) {
    this.time = time;
  }

  setEnd(end: number) {
    this.end = end;
  }

  setPlaying(isPlaying: boolean) {
    this.isPlaying = isPlaying;
  }

  setScrubbing(isScrubbing: boolean) {
    this.isScrubbing = isScrubbing;
  }
}
