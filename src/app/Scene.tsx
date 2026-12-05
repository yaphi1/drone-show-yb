"use client";

import { Environment } from "@react-three/drei";
import { Canvas, type DefaultGLProps } from "@react-three/fiber";
import { WebGPURenderer } from "three/webgpu";
import { Model as DroneModel } from "./Drone";

// R3F creates a WebGLRenderer unless given a renderer factory. WebGPURenderer
// falls back to a WebGL 2 backend in browsers without WebGPU support.
async function createWebGPURenderer({ canvas, antialias, alpha }: DefaultGLProps) {
  const renderer = new WebGPURenderer({
    // <Canvas> always passes its DOM canvas. R3F's type also allows an
    // OffscreenCanvas stub that three's types don't accept.
    canvas: canvas as HTMLCanvasElement,
    antialias,
    alpha,
    // Matches R3F's WebGL default. WebGPU has no "default" option to forward.
    powerPreference: "high-performance",
  });
  await renderer.init();
  return renderer;
}

export default function Scene() {
  return (
    <Canvas gl={createWebGPURenderer} camera={{ position: [0, 0.25, 0.45] }}>
      <Environment preset="dawn" background={true} backgroundBlurriness={1} />
      <ambientLight intensity={0.8} />
      <directionalLight position={[10, 5, 10]} intensity={2.5} />
      <DroneModel />
    </Canvas>
  );
}
