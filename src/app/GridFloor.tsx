import { useMemo } from "react";
import { abs, color, float, fract, fwidth, length, min, positionWorld, smoothstep } from "three/tsl";

const FLOOR_SIZE = 400;
const CELL_SIZE = 8;
const LINE_COLOR = "#00e5ff";
/** Low on purpose: against the black sky, brighter lines drown out the drones. */
const GLOW_INTENSITY = 0.6;
/** Lines fade out between these distances from the center, so the floor has no hard edge. */
const FADE_START = 60;
const FADE_END = 180;

/** A black floor with glowing cyan grid lines, drawn in the shader so they stay crisp up close. */
export function GridFloor() {
  const emissiveNode = useMemo(() => {
    const cell = positionWorld.xz.div(CELL_SIZE);
    // Distance to the nearest line, measured in pixels, keeps lines one pixel wide at any distance.
    const pixelsToLine = abs(fract(cell.sub(0.5)).sub(0.5)).div(fwidth(cell));
    const lineStrength = float(1).sub(min(min(pixelsToLine.x, pixelsToLine.y), 1));
    const fade = float(1).sub(smoothstep(FADE_START, FADE_END, length(positionWorld.xz)));
    return color(LINE_COLOR).mul(lineStrength.mul(fade).mul(GLOW_INTENSITY));
  }, []);

  return (
    <mesh rotation-x={-Math.PI / 2}>
      <planeGeometry args={[FLOOR_SIZE, FLOOR_SIZE]} />
      <meshStandardNodeMaterial
        color="black"
        roughness={0.4}
        metalness={0.6}
        emissiveNode={emissiveNode}
      />
    </mesh>
  );
}
