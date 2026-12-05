import { useGLTF } from "@react-three/drei";
import type { ObjectMap } from "@react-three/fiber";
import { useMemo } from "react";
import {
  abs,
  color,
  float,
  instanceIndex,
  mix,
  positionLocal,
  rotate,
  smoothstep,
  varying,
  vec3,
} from "three/tsl";
import * as THREE from "three/webgpu";
import type { SpinDirection } from "./createFormation";

const DRONE_MODEL_PATH = "/models/drone.glb";

/**
 * useGLTF types nodes and materials as loose maps. These checks give the drone's parts real
 * types, and fail loudly if the model file loses a part the code relies on.
 */
function getMesh(nodes: ObjectMap["nodes"], name: string): THREE.Mesh {
  const node = nodes[name];
  if (!(node instanceof THREE.Mesh)) {
    throw new Error(`${DRONE_MODEL_PATH} has no mesh named "${name}"`);
  }
  return node;
}

function getStandardMaterial(
  materials: ObjectMap["materials"],
  name: string,
): THREE.MeshStandardMaterial {
  const material = materials[name];
  if (!(material instanceof THREE.MeshStandardMaterial)) {
    throw new Error(`${DRONE_MODEL_PATH} has no standard material named "${name}"`);
  }
  return material;
}

export type DronePartSpec = {
  /** The part as loaded from the GLB. Its position is its offset within the drone. */
  mesh: THREE.Mesh;
  /** "light" marks the glowing part, which gets an emissive material instead. */
  material: THREE.MeshStandardMaterial | "light";
  /** Set for propellers, which spin about their own vertical axis. */
  spinDirection?: SpinDirection;
};

/** Every part of the drone model. Shared by the swarm and the formation built from the model. */
export function useDroneParts(): DronePartSpec[] {
  const { nodes, materials } = useGLTF(DRONE_MODEL_PATH);

  return useMemo(() => {
    const body = getStandardMaterial(materials, "body");
    const metal = getStandardMaterial(materials, "metal");
    const part = (
      name: string,
      material: DronePartSpec["material"],
      spinDirection?: SpinDirection,
    ) => ({ mesh: getMesh(nodes, name), material, spinDirection });

    return [
      part("arms", body),
      part("body", body),
      part("light", "light"),
      // Neighboring propellers on a quadcopter spin in opposite directions so their torques
      // cancel and the drone doesn't twist. These go around the drone in order, so they alternate.
      part("propeller", body, 1),
      part("propeller002", body, -1),
      part("propeller003", body, 1),
      part("propeller004", body, -1),
      part("propeller_fasteners", metal),
      part("washer", body),
    ];
  }, [nodes, materials]);
}

const LIGHT_COLOR = "#9be7ff";
/** The light's plain surface color while it's off. It turns black as it lights, leaving only the glow. */
const LIGHT_OFF_COLOR = "#ffffff";
/** At full light level. Values above 1 push the light past the bloom pass's threshold. */
const LIGHT_INTENSITY = 2;

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/** The glowing line at the edge of the wireframe-to-solid scan. Width is in world units. */
const SCAN_EDGE = { width: 0.04, intensity: 1.5 };
/**
 * The scan sweeps along this horizontal direction within each drone. The show's camera looks
 * from the +x/+z diagonal, so this runs left to right on screen.
 */
const SCAN_DIRECTION = new THREE.Vector2(Math.SQRT1_2, -Math.SQRT1_2);

type DroneSwarmProps = {
  count: number;
  /** Each drone's position, evaluated per instance on the GPU (it can read `instanceIndex`). */
  dronePosition: THREE.Node<"vec3">;
  /** How far the propellers have turned, in radians. Positive turns counterclockwise from above. */
  propellerAngle: THREE.Node<"float">;
  /** 0 to 1: how brightly the lights glow. */
  lightLevel: THREE.Node<"float">;
  /** 1 where fog is clear, 0 where it's solid. Fades the glow, which fog doesn't cover. */
  fogVisibility: THREE.Node<"float">;
  /** 0 to 1: how far a scan has swept across each drone, turning it from wireframe to solid. */
  solidReveal: THREE.Node<"float">;
  /** Whether the scan is still running, so the wireframe still shows ahead of it. */
  isRevealing: boolean;
  /** Shows every drone fully as wireframe, overriding the scan. */
  wireframe: boolean;
};

/**
 * Draws every drone with one instanced draw call per model part (9 in total), however many
 * drones there are, plus 9 more while wireframe shows alongside solid. Positions and spinning
 * propellers are computed in the vertex shader, so moving the drones costs no CPU work.
 */
export function DroneSwarm(props: DroneSwarmProps) {
  const parts = useDroneParts();
  const scanRange = useMemo(() => getScanRange(parts), [parts]);

  return parts.map((part) => (
    <DronePart key={part.mesh.name} part={part} scanRange={scanRange} {...props} />
  ));
}

/** Where the drone starts and ends along the scan direction, with a margin for the glowing edge. */
function getScanRange(parts: DronePartSpec[]) {
  let min = Infinity;
  let max = -Infinity;
  for (const { mesh } of parts) {
    mesh.geometry.computeBoundingBox();
    const { min: low, max: high } = mesh.geometry.boundingBox!;
    for (const x of [low.x, high.x]) {
      for (const z of [low.z, high.z]) {
        const along =
          (x + mesh.position.x) * SCAN_DIRECTION.x + (z + mesh.position.z) * SCAN_DIRECTION.y;
        min = Math.min(min, along);
        max = Math.max(max, along);
      }
    }
  }
  return { min: min - SCAN_EDGE.width, max: max + SCAN_EDGE.width };
}

type DronePartProps = DroneSwarmProps & {
  part: DronePartSpec;
  scanRange: { min: number; max: number };
};

/**
 * Places one model part in every drone. The position node runs per vertex: it spins the part
 * about its own center if needed, moves it to its spot within the drone, then to the drone's
 * position. Normals aren't rotated with spinning propellers; at this speed nobody can tell.
 *
 * During the scan the part is drawn twice: solid behind the scan line and wireframe ahead of it.
 */
function DronePart({
  part,
  count,
  dronePosition,
  propellerAngle,
  lightLevel,
  fogVisibility,
  solidReveal,
  isRevealing,
  wireframe,
  scanRange,
}: DronePartProps) {
  const { mesh, material, spinDirection } = part;

  const nodes = useMemo(() => {
    // Stepping each drone's phase by the golden angle keeps propellers out of lockstep
    // without needing randomness.
    const phase = float(instanceIndex).mul(GOLDEN_ANGLE);
    const partLocal = spinDirection
      ? rotate(positionLocal, vec3(0, propellerAngle.add(phase).mul(spinDirection), 0))
      : positionLocal;
    const inDrone = partLocal.add(vec3(...mesh.position.toArray()));

    // Measured within the drone, so the scan moves with it.
    const alongScan = varying(
      inDrone.x.mul(SCAN_DIRECTION.x).add(inDrone.z.mul(SCAN_DIRECTION.y)),
    );
    const scanLine = mix(float(scanRange.min), float(scanRange.max), solidReveal);
    const behindScanLine = scanLine.sub(alongScan);
    // A band brightest right at the line, shown only while the scan is partway across.
    const scanGlow = float(1)
      .sub(smoothstep(0, SCAN_EDGE.width, abs(behindScanLine)))
      .mul(smoothstep(0, 0.05, solidReveal))
      .mul(float(1).sub(smoothstep(0.95, 1, solidReveal)))
      .mul(SCAN_EDGE.intensity);
    const scanGlowColor = color(LIGHT_COLOR).mul(scanGlow);

    return {
      position: inDrone.add(dronePosition),
      solidMask: behindScanLine.greaterThanEqual(0),
      wireframeMask: behindScanLine.lessThan(0),
      lightColor: mix(color(LIGHT_OFF_COLOR), color("black"), lightLevel),
      lightGlow: color(LIGHT_COLOR)
        .mul(lightLevel.mul(fogVisibility).mul(LIGHT_INTENSITY))
        .add(scanGlowColor),
      scanGlow: scanGlowColor,
    };
  }, [mesh, spinDirection, dronePosition, propellerAngle, lightLevel, fogVisibility, solidReveal, scanRange]);

  const layer = (isWireframe: boolean) => {
    // The W key's full wireframe skips the scan, so nothing is masked.
    const maskNode = wireframe ? null : isWireframe ? nodes.wireframeMask : nodes.solidMask;
    return (
      // Culling would use the bounding box of one undisplaced part, so it's turned off.
      <mesh geometry={mesh.geometry} count={count} frustumCulled={false}>
        {material === "light" ? (
          <meshStandardNodeMaterial
            colorNode={nodes.lightColor}
            emissiveNode={nodes.lightGlow}
            wireframe={isWireframe}
            positionNode={nodes.position}
            maskNode={maskNode}
          />
        ) : (
          <meshStandardNodeMaterial
            color={material.color}
            roughness={material.roughness}
            metalness={material.metalness}
            side={material.side}
            emissiveNode={nodes.scanGlow}
            wireframe={isWireframe}
            positionNode={nodes.position}
            maskNode={maskNode}
          />
        )}
      </mesh>
    );
  };

  return (
    <>
      {!wireframe && layer(false)}
      {(wireframe || isRevealing) && layer(true)}
    </>
  );
}

useGLTF.preload(DRONE_MODEL_PATH);
