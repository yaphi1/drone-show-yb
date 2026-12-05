import { useGLTF } from "@react-three/drei";
import type { ObjectMap } from "@react-three/fiber";
import { useMemo } from "react";
import { float, instanceIndex, positionLocal, rotate, time, vec3 } from "three/tsl";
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

/** Radians per second. A positive direction turns counterclockwise seen from above. */
const PROPELLER_SPEED = 18;
const LIGHT_COLOR = "#9be7ff";
/** Values above 1 push the light past the bloom pass's threshold. */
const LIGHT_INTENSITY = 2;

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

type DroneSwarmProps = {
  count: number;
  /** Each drone's position, evaluated per instance on the GPU (it can read `instanceIndex`). */
  dronePosition: THREE.Node<"vec3">;
  wireframe?: boolean;
};

/**
 * Draws every drone with one instanced draw call per model part (9 in total), however many
 * drones there are. Positions and spinning propellers are computed in the vertex shader, so
 * moving the drones costs no CPU work.
 */
export function DroneSwarm({ count, dronePosition, wireframe = false }: DroneSwarmProps) {
  const parts = useDroneParts();

  return parts.map((part) => (
    <DronePart
      key={part.mesh.name}
      part={part}
      count={count}
      dronePosition={dronePosition}
      wireframe={wireframe}
    />
  ));
}

type DronePartProps = {
  part: DronePartSpec;
  count: number;
  dronePosition: THREE.Node<"vec3">;
  wireframe: boolean;
};

/**
 * Places one model part in every drone. The position node runs per vertex: it spins the part
 * about its own center if needed, moves it to its spot within the drone, then to the drone's
 * position. Normals aren't rotated with spinning propellers; at this speed nobody can tell.
 */
function DronePart({ part, count, dronePosition, wireframe }: DronePartProps) {
  const { mesh, material, spinDirection } = part;

  const positionNode = useMemo(() => {
    // Stepping each drone's phase by the golden angle keeps propellers out of lockstep
    // without needing randomness.
    const phase = float(instanceIndex).mul(GOLDEN_ANGLE);
    const partLocal = spinDirection
      ? rotate(
          positionLocal,
          vec3(0, time.mul(PROPELLER_SPEED).add(phase).mul(spinDirection), 0),
        )
      : positionLocal;
    return partLocal.add(vec3(...mesh.position.toArray())).add(dronePosition);
  }, [mesh, spinDirection, dronePosition]);

  return (
    // Culling would use the bounding box of one undisplaced part, so it's turned off.
    <mesh geometry={mesh.geometry} count={count} frustumCulled={false}>
      {material === "light" ? (
        <meshStandardNodeMaterial
          color="black"
          emissive={LIGHT_COLOR}
          emissiveIntensity={LIGHT_INTENSITY}
          wireframe={wireframe}
          positionNode={positionNode}
        />
      ) : (
        <meshStandardNodeMaterial
          color={material.color}
          roughness={material.roughness}
          metalness={material.metalness}
          side={material.side}
          wireframe={wireframe}
          positionNode={positionNode}
        />
      )}
    </mesh>
  );
}

useGLTF.preload(DRONE_MODEL_PATH);
