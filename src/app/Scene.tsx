"use client";

import { Environment } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { Model as DroneModel } from "./Drone";

export default function Scene() {
  return (
    <Canvas camera={{ position: [0, 0.25, 0.45] }}>
      <Environment preset="dawn" background={true} backgroundBlurriness={1} />
      <ambientLight intensity={0.8} />
      <directionalLight position={[10, 5, 10]} intensity={2.5} />
      <DroneModel />
    </Canvas>
  );
}
