"use client";

import { Environment, OrbitControls } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { useEffect, useState } from "react";
import { Bloom } from "./Bloom";
import { DroneShow, FORMATION_HEIGHT } from "./DroneShow";
import { GridFloor } from "./GridFloor";

const BACKGROUND_COLOR = "#000000";
/** Cool, dim moonlight so the scene reads as night and the glowing parts stand out. */
const MOONLIGHT_COLOR = "#7fa8ff";
/**
 * Low and back on a diagonal, so the giant drone shows two sides instead of one flat face. Aimed
 * a little below the formation, so the view tilts slightly up and the floor fills the bottom of
 * the frame. Far enough back that the nearest big propeller's top stays in frame.
 */
const CAMERA_DISTANCE = 90;
const CAMERA_POSITION: [number, number, number] = [
  CAMERA_DISTANCE * Math.SQRT1_2,
  6,
  CAMERA_DISTANCE * Math.SQRT1_2,
];
const CAMERA_TARGET: [number, number, number] = [0, FORMATION_HEIGHT - 5, 0];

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
  const isWireframe = useKeyToggle("w");

  return (
    <Canvas camera={{ position: CAMERA_POSITION }}>
      <color attach="background" args={[BACKGROUND_COLOR]} />
      {/* Lights reflections only. The background stays plain black, so no stars show. */}
      <Environment preset="night" environmentIntensity={0.3} />
      <ambientLight intensity={0.15} />
      <directionalLight position={[10, 20, 10]} intensity={0.6} color={MOONLIGHT_COLOR} />
      <OrbitControls target={CAMERA_TARGET} />
      <GridFloor />
      <DroneShow wireframe={isWireframe} />
      <Bloom />
    </Canvas>
  );
}
