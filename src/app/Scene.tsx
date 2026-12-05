"use client";

import { Canvas } from "@react-three/fiber";
import { Suspense, useState } from "react";
import { Bloom } from "./Bloom";
import { ShowSequence } from "./ShowSequence";
import { ShowClock } from "./showClock";
import { TimelineControls } from "./TimelineControls";

export default function Scene() {
  const [clock] = useState(() => new ShowClock());

  return (
    <>
      {/* A near plane closer than the default keeps the close-up drone from being clipped. */}
      <Canvas camera={{ near: 0.01 }}>
        <ambientLight intensity={0.15} />
        {/* The show's clock starts once the drone model and environment maps have loaded. */}
        <Suspense fallback={null}>
          <ShowSequence clock={clock} />
        </Suspense>
        <Bloom />
      </Canvas>
      <TimelineControls clock={clock} />
    </>
  );
}
