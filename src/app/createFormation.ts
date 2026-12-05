import * as THREE from "three/webgpu";

/** 1 turns counterclockwise seen from above, -1 clockwise. */
export type SpinDirection = 1 | -1;

export type FormationPart = {
  /** The part as loaded from the GLB. Its position is its offset within the model. */
  mesh: THREE.Mesh;
  /** Set for parts that spin about their own vertical axis, like propellers. */
  spinDirection?: SpinDirection;
};

export type FormationSlot = {
  position: THREE.Vector3;
  /** Set for slots on a spinning part, which circle the part's center. */
  spin?: { center: THREE.Vector3; direction: SpinDirection };
};

type FormationOptions = {
  scale: number;
  /** Closest two drones may get. Keep it above a drone's width so they never collide. */
  spacing: number;
  /** Added to every slot after scaling, e.g. to lift the formation into the sky. */
  offset: THREE.Vector3;
};

/**
 * Turns a model into drone slots: points on the scaled-up model's edges, kept at least `spacing`
 * apart. Edges rather than just vertices so large flat faces still get outlined.
 *
 * Spinning parts are sampled first. Slots on other parts that would sit in a spinning part's
 * path are dropped, so circling drones never hit stationary ones.
 */
export function createFormation(parts: FormationPart[], options: FormationOptions) {
  const { spacing } = options;
  const accepted = new SpatialHash(spacing);
  const slots: FormationSlot[] = [];
  const sweptDiscs: SweptDisc[] = [];

  const stationaryParts = parts.filter((part) => !part.spinDirection);

  for (const { mesh, spinDirection } of parts) {
    if (!spinDirection) {
      continue;
    }
    const center = toFormationSpace(mesh.position, new THREE.Vector3(), options);
    sweptDiscs.push(getSweptDisc(mesh, center, options));
    for (const point of sampleEdges(mesh, options)) {
      if (accepted.tryAdd(point)) {
        slots.push({ position: point, spin: { center, direction: spinDirection } });
      }
    }
  }

  for (const { mesh } of stationaryParts) {
    for (const point of sampleEdges(mesh, options)) {
      const isInSpinPath = sweptDiscs.some((disc) => disc.isNear(point, spacing));
      if (!isInSpinPath && accepted.tryAdd(point)) {
        slots.push({ position: point });
      }
    }
  }

  return slots;
}

function toFormationSpace(
  modelPoint: THREE.Vector3,
  target: THREE.Vector3,
  { scale, offset }: FormationOptions,
) {
  return target.copy(modelPoint).multiplyScalar(scale).add(offset);
}

/** Points along every triangle edge of the mesh, at most half a spacing apart. */
function* sampleEdges(mesh: THREE.Mesh, options: FormationOptions) {
  const positions = mesh.geometry.getAttribute("position");
  const index = mesh.geometry.getIndex();
  const vertexCount = index ? index.count : positions.count;
  const step = options.spacing / 2;

  const toPoint = (i: number) => {
    const vertex = index ? index.getX(i) : i;
    const point = new THREE.Vector3().fromBufferAttribute(positions, vertex).add(mesh.position);
    return toFormationSpace(point, point, options);
  };

  for (let triangle = 0; triangle + 2 < vertexCount; triangle += 3) {
    const corners = [toPoint(triangle), toPoint(triangle + 1), toPoint(triangle + 2)];
    for (let edge = 0; edge < 3; edge++) {
      const start = corners[edge];
      const end = corners[(edge + 1) % 3];
      const steps = Math.max(1, Math.ceil(start.distanceTo(end) / step));
      for (let i = 0; i < steps; i++) {
        yield new THREE.Vector3().lerpVectors(start, end, i / steps);
      }
    }
  }
}

type SweptDisc = { isNear: (point: THREE.Vector3, margin: number) => boolean };

/** The flat cylinder a spinning part sweeps through, in formation space. */
function getSweptDisc(mesh: THREE.Mesh, center: THREE.Vector3, options: FormationOptions) {
  mesh.geometry.computeBoundingBox();
  const box = mesh.geometry.boundingBox!;
  const radius =
    Math.max(Math.hypot(box.min.x, box.min.z), Math.hypot(box.max.x, box.max.z)) * options.scale;
  const halfHeight = ((box.max.y - box.min.y) / 2) * options.scale;

  return {
    isNear(point: THREE.Vector3, margin: number) {
      const horizontalDistance = Math.hypot(point.x - center.x, point.z - center.z);
      return (
        horizontalDistance < radius + margin && Math.abs(point.y - center.y) < halfHeight + margin
      );
    },
  };
}

/** Buckets points into cubes one spacing wide, so a neighbor check only scans 27 cubes. */
class SpatialHash {
  private readonly cells = new Map<string, THREE.Vector3[]>();

  constructor(private readonly spacing: number) {}

  /** Adds the point unless another point is closer than the spacing. Returns whether it was added. */
  tryAdd(point: THREE.Vector3) {
    const cx = Math.floor(point.x / this.spacing);
    const cy = Math.floor(point.y / this.spacing);
    const cz = Math.floor(point.z / this.spacing);

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const neighbors = this.cells.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? [];
          if (neighbors.some((other) => other.distanceTo(point) < this.spacing)) {
            return false;
          }
        }
      }
    }

    const key = `${cx},${cy},${cz}`;
    const cell = this.cells.get(key) ?? [];
    cell.push(point);
    this.cells.set(key, cell);
    return true;
  }
}
