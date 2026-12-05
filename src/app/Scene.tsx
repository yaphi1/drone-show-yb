"use client";

import { Canvas } from "@react-three/fiber";
import { Suspense } from "react";
import { Bloom } from "./Bloom";
import { ShowSequence } from "./ShowSequence";

export default function Scene() {
  return (
    // A near plane closer than the default keeps the close-up drone from being clipped.
    <Canvas camera={{ near: 0.01 }}>
      <ambientLight intensity={0.15} />
      {/* The show's clock starts once the drone model and environment maps have loaded. */}
      <Suspense fallback={null}>
        <ShowSequence />
      </Suspense>
      <Bloom />
    </Canvas>
  );
}
