import { useMemo } from "react";
import { abs, color, float, fract, fwidth, length, min, mix, positionWorld, smoothstep } from "three/tsl";
import type * as THREE from "three/webgpu";

const FLOOR_SIZE = 400;
const CELL_SIZE = 12;
/** At dawn: pale ground with dark lines, matching the white sky. */
const DAWN_FLOOR_COLOR = "#f4f4f4";
const DAWN_LINE_COLOR = "#000000";
/** At night: black ground with glowing cyan lines. */
const NIGHT_FLOOR_COLOR = "#000000";
const NIGHT_LINE_COLOR = "#00e5ff";
/** Low on purpose: against the black sky, brighter lines drown out the drones. */
const GLOW_INTENSITY = 0.6;
/** Lines fade out between these distances from the center, so the floor has no hard edge. */
const FADE_START = 60;
const FADE_END = 180;

/**
 * The floor with grid lines, drawn in the shader so they stay crisp up close. `night` runs from 0
 * (matte pale floor, black lines) to 1 (glossy black floor, glowing cyan lines).
 */
type GridFloorProps = {
  night: THREE.Node<"float">;
  /** 1 where fog is clear, 0 where it's solid. Fades the glow, which fog doesn't cover. */
  fogVisibility: THREE.Node<"float">;
};

export function GridFloor({ night, fogVisibility }: GridFloorProps) {
  const { colorNode, emissiveNode, roughnessNode, metalnessNode } = useMemo(() => {
    const cell = positionWorld.xz.div(CELL_SIZE);
    // Distance to the nearest line, measured in pixels, keeps lines one pixel wide at any distance.
    const pixelsToLine = abs(fract(cell.sub(0.5)).sub(0.5)).div(fwidth(cell));
    const lineStrength = float(1).sub(min(min(pixelsToLine.x, pixelsToLine.y), 1));
    const fade = float(1).sub(smoothstep(FADE_START, FADE_END, length(positionWorld.xz)));
    const line = lineStrength.mul(fade);

    const dawnColor = mix(color(DAWN_FLOOR_COLOR), color(DAWN_LINE_COLOR), line);
    return {
      colorNode: mix(dawnColor, color(NIGHT_FLOOR_COLOR), night),
      emissiveNode: color(NIGHT_LINE_COLOR).mul(line.mul(night).mul(fogVisibility).mul(GLOW_INTENSITY)),
      // Matte at dawn, so the floor doesn't mirror the sky. Glossy at night, for reflections.
      roughnessNode: mix(float(1), float(0.4), night),
      metalnessNode: mix(float(0), float(0.6), night),
    };
  }, [night, fogVisibility]);

  return (
    <mesh rotation-x={-Math.PI / 2}>
      <planeGeometry args={[FLOOR_SIZE, FLOOR_SIZE]} />
      <meshStandardNodeMaterial
        colorNode={colorNode}
        emissiveNode={emissiveNode}
        roughnessNode={roughnessNode}
        metalnessNode={metalnessNode}
      />
    </mesh>
  );
}
