"use client";

import { Canvas } from "@react-three/fiber";
import { Suspense, useEffect, useState } from "react";
import { Bloom } from "./Bloom";
import { ShowSequence } from "./ShowSequence";

/** Flips on each press of `key`, ignoring held-key repeats and shortcuts like Cmd+W. */
function useKeyToggle(key: string) {
  const [isOn, setIsOn] = useState(false);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const isShortcut = event.metaKey || event.ctrlKey || event.altKey;
      if (event.key.toLowerCase() === key && !event.repeat && !isShortcut) {
        setIsOn((wasOn) => !wasOn);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [key]);

  return isOn;
}

export default function Scene() {
  const isWireframeToggled = useKeyToggle("w");

  return (
    // A near plane closer than the default keeps the close-up drone from being clipped.
    <Canvas camera={{ near: 0.01 }}>
      <ambientLight intensity={0.15} />
      {/* The show's clock starts once the drone model and environment maps have loaded. */}
      <Suspense fallback={null}>
        <ShowSequence isWireframeToggled={isWireframeToggled} />
      </Suspense>
      <Bloom />
    </Canvas>
  );
}
