import { useGLTF } from "@react-three/drei";
import type { ObjectMap } from "@react-three/fiber";
import { useMemo } from "react";
import { instanceIndex, instancedArray, positionLocal, rotate, time, vec3 } from "three/tsl";
import * as THREE from "three/webgpu";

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

/** Radians per second. */
const PROPELLER_SPEED = 18;
const LIGHT_COLOR = "#9be7ff";
/** Values above 1 push the light past the bloom pass's threshold. */
const LIGHT_INTENSITY = 6;

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

type DronePositions = THREE.StorageBufferNode<"vec4">;

type DroneSwarmProps = {
  /** One drone per xyz triple. */
  positions: Float32Array;
  wireframe?: boolean;
};

/**
 * Draws every drone with one instanced draw call per model part (9 in total), however many
 * drones there are. Drone positions live in a GPU storage buffer, so a compute shader can move
 * them later without a CPU round trip. Propellers spin in the vertex shader for the same reason.
 */
export function DroneSwarm({ positions, wireframe = false }: DroneSwarmProps) {
  const { nodes, materials } = useGLTF(DRONE_MODEL_PATH);
  const bodyMaterial = getStandardMaterial(materials, "body");
  const metalMaterial = getStandardMaterial(materials, "metal");
  const count = positions.length / 3;

  const dronePositions = useMemo(() => {
    // vec4 rather than vec3 because WGSL pads vec3 array elements to 16 bytes.
    // w holds a propeller phase so the drones don't spin in lockstep. Stepping by the golden
    // angle scatters the phases evenly without needing randomness.
    const data = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      data.set(positions.subarray(i * 3, i * 3 + 3), i * 4);
      data[i * 4 + 3] = (i * GOLDEN_ANGLE) % (Math.PI * 2);
    }
    return instancedArray(data, "vec4");
  }, [positions, count]);

  const partProps = { count, dronePositions, wireframe };

  return (
    <>
      <DronePart {...partProps} mesh={getMesh(nodes, "arms")} material={bodyMaterial} />
      <DronePart {...partProps} mesh={getMesh(nodes, "body")} material={bodyMaterial} />
      <DroneLight {...partProps} mesh={getMesh(nodes, "light")} />
      <DronePart {...partProps} mesh={getMesh(nodes, "propeller")} material={bodyMaterial} spins />
      <DronePart {...partProps} mesh={getMesh(nodes, "propeller002")} material={bodyMaterial} spins />
      <DronePart {...partProps} mesh={getMesh(nodes, "propeller003")} material={bodyMaterial} spins />
      <DronePart {...partProps} mesh={getMesh(nodes, "propeller004")} material={bodyMaterial} spins />
      <DronePart {...partProps} mesh={getMesh(nodes, "propeller_fasteners")} material={metalMaterial} />
      <DronePart {...partProps} mesh={getMesh(nodes, "washer")} material={bodyMaterial} />
    </>
  );
}

type DronePartBaseProps = {
  /** The part as loaded from the GLB. Its position is its offset within the drone. */
  mesh: THREE.Mesh;
  count: number;
  dronePositions: DronePositions;
  wireframe: boolean;
};

/**
 * Places one model part in every drone. The returned node runs per vertex: it spins the part
 * about its own center if asked, moves it to its spot within the drone, then to the drone's
 * position. Normals aren't rotated with spinning propellers; at this speed nobody can tell.
 */
function usePartPosition({ mesh, dronePositions }: DronePartBaseProps, spins = false) {
  return useMemo(() => {
    const drone = dronePositions.element(instanceIndex);
    const partLocal = spins
      ? rotate(positionLocal, vec3(0, time.mul(PROPELLER_SPEED).add(drone.w), 0))
      : positionLocal;
    return partLocal.add(vec3(...mesh.position.toArray())).add(drone.xyz);
  }, [mesh, dronePositions, spins]);
}

function DronePart(
  props: DronePartBaseProps & { material: THREE.MeshStandardMaterial; spins?: boolean },
) {
  const { mesh, material, count, wireframe, spins } = props;
  const positionNode = usePartPosition(props, spins);

  return (
    // Culling would use the bounding box of one undisplaced part, so it's turned off.
    <mesh geometry={mesh.geometry} count={count} frustumCulled={false}>
      <meshStandardNodeMaterial
        color={material.color}
        roughness={material.roughness}
        metalness={material.metalness}
        side={material.side}
        wireframe={wireframe}
        positionNode={positionNode}
      />
    </mesh>
  );
}

/** The drone's light. Its emissive output is what the bloom pass makes glow. */
function DroneLight(props: DronePartBaseProps) {
  const { mesh, count, wireframe } = props;
  const positionNode = usePartPosition(props);

  return (
    <mesh geometry={mesh.geometry} count={count} frustumCulled={false}>
      <meshStandardNodeMaterial
        color="black"
        emissive={LIGHT_COLOR}
        emissiveIntensity={LIGHT_INTENSITY}
        wireframe={wireframe}
        positionNode={positionNode}
      />
    </mesh>
  );
}

useGLTF.preload(DRONE_MODEL_PATH);
