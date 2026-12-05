"use client";

import { Environment } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { useEffect, useState } from "react";
import { Bloom } from "./Bloom";
import { DroneSwarm } from "./Drone";

const GRID_SIZE = 10;
const GRID_SPACING = 0.6;

/** A placeholder formation until drones fly to a shape: a flat square grid centered on the origin. */
function createGridPositions(): Float32Array {
  const positions = new Float32Array(GRID_SIZE * GRID_SIZE * 3);
  const halfWidth = ((GRID_SIZE - 1) * GRID_SPACING) / 2;
  for (let row = 0; row < GRID_SIZE; row++) {
    for (let column = 0; column < GRID_SIZE; column++) {
      const offset = (row * GRID_SIZE + column) * 3;
      positions[offset] = column * GRID_SPACING - halfWidth;
      positions[offset + 2] = row * GRID_SPACING - halfWidth;
    }
  }
  return positions;
}

const gridPositions = createGridPositions();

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
    <Canvas camera={{ position: [0, 3, 6] }}>
      <Environment preset="dawn" background={true} backgroundBlurriness={1} />
      <ambientLight intensity={0.8} />
      <directionalLight position={[10, 5, 10]} intensity={2.5} />
      <DroneSwarm positions={gridPositions} wireframe={isWireframe} />
      <Bloom />
    </Canvas>
  );
}
