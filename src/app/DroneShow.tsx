import { useMemo } from "react";
import { instancedArray, instanceIndex, mix, rotate, sin, smoothstep, time, vec3 } from "three/tsl";
import * as THREE from "three/webgpu";
import { type FormationSlot, createFormation } from "./createFormation";
import { DroneSwarm, useDroneParts } from "./Drone";

/** How many times bigger than one drone the formation is. */
const FORMATION_SCALE = 170;
/** Closest two drones get in formation. One drone is about 0.5 wide. */
const FORMATION_SPACING = 0.7;
/** Lifts the formation so its lowest drones hover well above the floor. */
export const FORMATION_HEIGHT = 30;
/** Radians per second. Slow, so the big propellers read as part of one giant drone. */
const FORMATION_PROPELLER_SPEED = 0.8;

/**
 * The giant drone's hover. Each axis drifts on its own slow sine, with periods that don't divide
 * evenly, so the motion never visibly repeats. Amplitudes are in world units, speeds in radians
 * per second.
 */
const HOVER_DRIFT = {
  x: { amplitude: 1.5, speed: 0.31 },
  y: { amplitude: 0.6, speed: 0.73 },
  z: { amplitude: 1, speed: 0.23 },
};
/** Radians. About 2 degrees: enough to read as a lean without looking unstable. */
const HOVER_MAX_TILT = 0.035;

const LAUNCH_PAD_SPACING = 1.5;
/** Lifts drones on the pad so their light, which hangs below the body, clears the floor. */
const LAUNCH_PAD_HEIGHT = 0.03;
/** Seconds after the page starts rendering. */
const FIRST_TAKEOFF = 1.5;
/** Seconds between one row of launch pads taking off and the next. */
const ROW_TAKEOFF_STAGGER = 0.3;
const FLIGHT_DURATION = 9;

type Flight = {
  slot: FormationSlot;
  launchPad: THREE.Vector3;
  takeoffTime: number;
  /** 1 or -1 around the slot's spin center, 0 for slots that hold still. */
  spinDirection: number;
};

/**
 * Drones take off from a grid of launch pads and fly to their slots in a giant version of the
 * drone. Slots on the giant drone's propellers keep circling, so the big propellers spin.
 */
export function DroneShow({ wireframe }: { wireframe: boolean }) {
  const parts = useDroneParts();

  const flights = useMemo(() => {
    const slots = createFormation(parts, {
      scale: FORMATION_SCALE,
      spacing: FORMATION_SPACING,
      offset: new THREE.Vector3(0, FORMATION_HEIGHT, 0),
    });
    return planFlights(slots);
  }, [parts]);

  const dronePosition = useMemo(() => createFlightPositionNode(flights), [flights]);

  return (
    <DroneSwarm count={flights.length} dronePosition={dronePosition} wireframe={wireframe} />
  );
}

/**
 * Lays launch pads out in rows and gives each row the slots at the matching depth, sorted left
 * to right. Neighbors on the ground stay neighbors in the air, so flight paths rarely cross.
 */
function planFlights(slots: FormationSlot[]): Flight[] {
  const columnCount = Math.ceil(Math.sqrt(slots.length));
  const rowCount = Math.ceil(slots.length / columnCount);
  const slotsFrontToBack = [...slots].sort((a, b) => a.position.z - b.position.z);
  const spinDirections = getSpinDirections(slots);
  const flights: Flight[] = [];

  for (let row = 0; row < rowCount; row++) {
    const rowSlots = slotsFrontToBack
      .slice(row * columnCount, (row + 1) * columnCount)
      .sort((a, b) => a.position.x - b.position.x);

    rowSlots.forEach((slot, column) => {
      const launchPad = new THREE.Vector3(
        (column - (rowSlots.length - 1) / 2) * LAUNCH_PAD_SPACING,
        LAUNCH_PAD_HEIGHT,
        (row - (rowCount - 1) / 2) * LAUNCH_PAD_SPACING,
      );
      flights.push({
        slot,
        launchPad,
        takeoffTime: FIRST_TAKEOFF + row * ROW_TAKEOFF_STAGGER,
        spinDirection: slot.spinCenter ? spinDirections.get(slot.spinCenter)! : 0,
      });
    });
  }

  return flights;
}

/** Neighboring propellers on a real drone spin in opposite directions, so these alternate too. */
function getSpinDirections(slots: FormationSlot[]) {
  const spinCenters = [...new Set(slots.flatMap((slot) => slot.spinCenter ?? []))];
  const centersByAngle = spinCenters.sort(
    (a, b) => Math.atan2(a.z, a.x) - Math.atan2(b.z, b.x),
  );
  return new Map(centersByAngle.map((center, i) => [center, i % 2 === 0 ? 1 : -1]));
}

/**
 * Each drone's position as a function of time: eased from its launch pad toward its slot, with
 * spinning slots circling their center and every slot hovering with the giant drone the whole way.
 */
function createFlightPositionNode(flights: Flight[]) {
  // vec4 rather than vec3 because WGSL pads vec3 array elements to 16 bytes anyway, so the
  // spare w carries one extra value per drone.
  const launchData = new Float32Array(flights.length * 4);
  const slotData = new Float32Array(flights.length * 4);
  const spinCenterData = new Float32Array(flights.length * 4);

  flights.forEach((flight, i) => {
    launchData.set([...flight.launchPad.toArray(), flight.takeoffTime], i * 4);
    slotData.set([...flight.slot.position.toArray(), flight.spinDirection], i * 4);
    spinCenterData.set(flight.slot.spinCenter?.toArray() ?? [0, 0, 0], i * 4);
  });

  const launch = instancedArray(launchData, "vec4").element(instanceIndex);
  const slot = instancedArray(slotData, "vec4").element(instanceIndex);
  const spinCenter = instancedArray(spinCenterData, "vec4").element(instanceIndex).xyz;

  const spinAngle = time.mul(FORMATION_PROPELLER_SPEED).mul(slot.w);
  const circlingSlot = rotate(slot.xyz.sub(spinCenter), vec3(0, spinAngle, 0)).add(spinCenter);
  const takeoffTime = launch.w;
  const flightProgress = smoothstep(takeoffTime, takeoffTime.add(FLIGHT_DURATION), time);
  return mix(launch.xyz, hover(circlingSlot), flightProgress);
}

/**
 * Moves a formation slot with the giant drone as it hovers: a slow drift plus a lean. A real
 * drone tilts toward where it's accelerating, and on a sine drift acceleration peaks at the far
 * ends of the swing, pointing back toward the middle. So the lean follows the same sine as the
 * drift, tipping the top back toward center as the drone slows at each end.
 */
function hover(slotPosition: THREE.Node<"vec3">) {
  const swingX = sin(time.mul(HOVER_DRIFT.x.speed));
  const swingY = sin(time.mul(HOVER_DRIFT.y.speed).add(1));
  const swingZ = sin(time.mul(HOVER_DRIFT.z.speed).add(2));

  const drift = vec3(
    swingX.mul(HOVER_DRIFT.x.amplitude),
    swingY.mul(HOVER_DRIFT.y.amplitude),
    swingZ.mul(HOVER_DRIFT.z.amplitude),
  );
  // Turning about +z tips the top toward -x, and turning about +x tips it toward +z.
  const lean = vec3(swingZ.mul(-HOVER_MAX_TILT), 0, swingX.mul(HOVER_MAX_TILT));

  const pivot = vec3(0, FORMATION_HEIGHT, 0);
  return rotate(slotPosition.sub(pivot), lean).add(pivot).add(drift);
}
