import { useMemo } from "react";
import {
  atan,
  clamp,
  float,
  instancedArray,
  instanceIndex,
  length,
  max,
  min,
  mix,
  rotate,
  select,
  sin,
  smoothstep,
  vec3,
} from "three/tsl";
import * as THREE from "three/webgpu";
import { type FormationSlot, createFormation } from "./createFormation";
import { type DronePartSpec, DroneSwarm } from "./Drone";
import { TIMELINE } from "./showTimeline";

/** How many times bigger than one drone the formation is. */
const FORMATION_SCALE = 170;
/** Closest two drones get in formation. One drone is about 0.5 wide. */
const FORMATION_SPACING = 0.7;
/** Lifts the formation so its lowest drones hover well above the floor. */
export const FORMATION_HEIGHT = 30;
/** Radians per second. Slow, so the big propellers read as part of one giant drone. */
const FORMATION_PROPELLER_SPEED = 0.8;
/** Radians per second for each drone's own propellers. */
const PROPELLER_SPEED = 18;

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

/** Space between neighbors in the flat grid the drones gather in before the formation. */
const GRID_SPACING = 1.5;
/** How high the flat grid hovers: a small hop for the first drone. */
export const GRID_HEIGHT = 0.8;
/**
 * Hovering drones hold position well but never perfectly: they wander a few millimeters as the
 * flight controller corrects for air. Each axis sums two sines with unrelated periods, so the
 * wander never visibly repeats. Amplitudes are in world units (a drone is about 0.5 wide), speeds
 * in radians per second.
 */
const HOVER_WANDER = {
  x: [{ amplitude: 0.006, speed: 0.53 }, { amplitude: 0.002, speed: 1.71 }],
  y: [{ amplitude: 0.005, speed: 0.83 }, { amplitude: 0.002, speed: 2.37 }],
  z: [{ amplitude: 0.006, speed: 0.61 }, { amplitude: 0.002, speed: 1.93 }],
};
/** Lifts the first drone so its light, which hangs below the body, clears the floor. */
const FLOOR_HEIGHT = 0.03;

/** How far beside its grid spot each drone starts: just past the fog while the camera is close. */
const FLY_IN_DISTANCE = 60;
/**
 * Up to how much farther out each row starts, so the rows don't all reach the grid in step. Every
 * drone in a row starts the same extra distance out, so no drone catches up with the one ahead.
 */
const FLY_IN_ROW_EXTRA_DISTANCE = 15;
/**
 * How far above or below its grid spot each drone starts, so they don't fly in as one flat sheet.
 * Each drone descends or climbs into line as it flies, reaching the grid's height on arrival.
 * Starting heights stay `GRID_HEIGHT - below` or more above the floor.
 */
const FLY_IN_HEIGHT_OFFSET = { below: 0.4, above: 4 };
/**
 * How the drones fly in, like real show drones: ease up to a steady cruise, then brake gently over
 * a long stretch and settle into place, rather than zipping in and stopping dead.
 */
const FLY_IN_MOTION = {
  /** World units per second. About 14 drone lengths a second. */
  cruiseSpeed: 7,
  /** Share of the trip spent speeding up. */
  accelerationShare: 0.25,
  /** Share of the trip spent braking. Longer than speeding up, so drones ease into their spots. */
  brakingShare: 0.45,
};
/**
 * Cruise speed as a multiple of the average speed. Speeding up and braking each cover half the
 * distance they would at cruise speed, so cruising has to make up the rest.
 */
const FLY_IN_CRUISE_FACTOR =
  1 / (1 - (FLY_IN_MOTION.accelerationShare + FLY_IN_MOTION.brakingShare) / 2);
/**
 * Seconds between the innermost and outermost columns setting off, so the grid fills outward.
 * Long, so a few drones trickle in around the hero while the camera is still close.
 */
const FLY_IN_COLUMN_SPREAD = 18.5;
/** Seconds between the front and back rows setting off, so the arrival isn't one flat wall. */
const FLY_IN_ROW_SPREAD = 1.5;
/** Seconds the full grid hovers before heading for the formation. */
const GRID_HOLD = 3;
/** Seconds between one grid row heading for the formation and the next. */
const ROW_DEPARTURE_STAGGER = 0.3;
const FORMATION_FLIGHT_DURATION = 9;

/**
 * How drones lean as they fly. A drone moves by tilting its thrust: it leans toward where it's
 * speeding up, back when braking, and a little forward at cruising speed to push through the air.
 */
const FLIGHT_LEAN = {
  /** World units per second squared. Against it, a sideways push of the same size leans 45 degrees. */
  gravity: 16,
  /** How much a drone leans into its speed, per second. */
  drag: 0.15,
  /** Radians. About 20 degrees, so fast starts and stops stay graceful. */
  maxAngle: 0.35,
  /**
   * Seconds. The lean follows the path's motion averaged over this much time either side, so
   * drones ease into a lean rather than snapping at the start of a flight.
   */
  smoothing: 0.3,
};

type Flight = {
  slot: FormationSlot;
  /** Where the drone hovers in the flat grid. */
  gridSpot: THREE.Vector3;
  /** Where it starts: on the floor for the first drone, off to one side for the rest. */
  start: THREE.Vector3;
  arrivalStart: number;
  arrivalEnd: number;
  /** When it leaves the grid for its formation slot. */
  departure: number;
};

export type ShowPlan = {
  /** The first flight is the hero's. */
  flights: Flight[];
  /** The grid spot of the drone that starts alone on the floor. */
  heroSpot: THREE.Vector3;
  /** Distance from the grid's center to its farthest drone. */
  gridRadius: number;
  /** When every drone has arrived in the grid. */
  gridComplete: number;
  formationStart: number;
  /** When the last drone settles into the formation. */
  formationEnd: number;
};

/**
 * One drone sits on the floor, takes off and hovers. The rest fly in from the sides to hover in
 * a flat grid around it. Then every drone flies to its slot in a giant version of the drone.
 */
export function planShow(parts: DronePartSpec[]): ShowPlan {
  const slots = createFormation(parts, {
    scale: FORMATION_SCALE,
    spacing: FORMATION_SPACING,
    offset: new THREE.Vector3(0, FORMATION_HEIGHT, 0),
  });

  const columnCount = Math.ceil(Math.sqrt(slots.length));
  const rowCount = Math.ceil(slots.length / columnCount);
  const slotsFrontToBack = [...slots].sort((a, b) => a.position.z - b.position.z);

  // Each grid row takes the slots at the matching depth, sorted left to right. Neighbors in the
  // grid stay neighbors in the formation, so flight paths rarely cross.
  const grid: { slot: FormationSlot; gridSpot: THREE.Vector3; row: number }[] = [];
  for (let row = 0; row < rowCount; row++) {
    const rowSlots = slotsFrontToBack
      .slice(row * columnCount, (row + 1) * columnCount)
      .sort((a, b) => a.position.x - b.position.x);
    rowSlots.forEach((slot, column) => {
      const gridSpot = new THREE.Vector3(
        (column - (rowSlots.length - 1) / 2) * GRID_SPACING,
        GRID_HEIGHT,
        (row - (rowCount - 1) / 2) * GRID_SPACING,
      );
      grid.push({ slot, gridSpot, row });
    });
  }

  const center = new THREE.Vector3(0, GRID_HEIGHT, 0);
  const hero = grid.reduce((closest, spot) =>
    spot.gridSpot.distanceTo(center) < closest.gridSpot.distanceTo(center) ? spot : closest,
  );
  const gridRadius = Math.max(...grid.map(({ gridSpot }) => gridSpot.distanceTo(center)));
  const maxColumnOffset = Math.max(...grid.map(({ gridSpot }) => Math.abs(gridSpot.x - hero.gridSpot.x)));

  const arrivals = grid.map(({ slot, gridSpot, row }, index) => {
    if (slot === hero.slot) {
      return {
        slot,
        gridSpot,
        row,
        start: new THREE.Vector3(gridSpot.x, FLOOR_HEIGHT, gridSpot.z),
        arrivalStart: TIMELINE.liftoffStart,
        arrivalEnd: TIMELINE.liftoffEnd,
      };
    }
    // Every drone in a row on one side travels the same distance, and inner ones set off first,
    // so a drone never catches up with the one ahead of it.
    const offset = gridSpot.x - hero.gridSpot.x;
    const side = offset < 0 ? -1 : 1;
    const arrivalStart =
      TIMELINE.flyInStart +
      (Math.abs(offset) / maxColumnOffset) * FLY_IN_COLUMN_SPREAD +
      (row / Math.max(rowCount - 1, 1)) * FLY_IN_ROW_SPREAD;
    const distance = FLY_IN_DISTANCE + seededRandom(row) * FLY_IN_ROW_EXTRA_DISTANCE;
    // Seeds past the rows' seeds, so a drone's height doesn't follow its row's distance.
    const heightOffset = THREE.MathUtils.lerp(
      -FLY_IN_HEIGHT_OFFSET.below,
      FLY_IN_HEIGHT_OFFSET.above,
      seededRandom(rowCount + index),
    );
    return {
      slot,
      gridSpot,
      row,
      // Differing heights can't bring two drones together: each stays at least a grid space ahead
      // of the next along x.
      start: gridSpot
        .clone()
        .setX(gridSpot.x + side * distance)
        .setY(gridSpot.y + heightOffset),
      arrivalStart,
      // Longer trips take proportionally longer, so every drone flies at the same speed.
      arrivalEnd: arrivalStart + (distance * FLY_IN_CRUISE_FACTOR) / FLY_IN_MOTION.cruiseSpeed,
    };
  });

  const gridComplete = Math.max(...arrivals.map(({ arrivalEnd }) => arrivalEnd));
  const formationStart = gridComplete + GRID_HOLD;
  // The hero goes first, so drawing just the first drone shows only the hero.
  const heroFirst = [
    ...arrivals.filter(({ slot }) => slot === hero.slot),
    ...arrivals.filter(({ slot }) => slot !== hero.slot),
  ];
  const flights = heroFirst.map(({ row, ...arrival }) => ({
    ...arrival,
    departure: formationStart + row * ROW_DEPARTURE_STAGGER,
  }));
  const formationEnd =
    formationStart + (rowCount - 1) * ROW_DEPARTURE_STAGGER + FORMATION_FLIGHT_DURATION;

  return { flights, heroSpot: hero.gridSpot, gridRadius, gridComplete, formationStart, formationEnd };
}

/** A fixed number from 0 to 1 for each seed, so the show plays the same way every time. */
function seededRandom(seed: number) {
  const value = Math.sin((seed + 1) * 12.9898) * 43758.5453;
  return value - Math.floor(value);
}

type DroneShowProps = {
  plan: ShowPlan;
  /** Seconds since the show started. */
  showTime: THREE.Node<"float">;
  /** 0 to 1: how brightly the drones' lights glow. */
  lightLevel: THREE.Node<"float">;
  /** 1 where fog is clear, 0 where it's solid. */
  fogVisibility: THREE.Node<"float">;
  /** 0 to 1: how far the wireframe-to-solid scan has swept across each drone. */
  solidReveal: THREE.Node<"float">;
  isRevealing: boolean;
  /** Before the fly-in, only the hero is drawn. The rest are off screen, and drawing them costs frames. */
  isHeroAlone: boolean;
};

export function DroneShow({ plan, showTime, isHeroAlone, ...swarmProps }: DroneShowProps) {
  const { dronePosition, droneTilt } = useMemo(() => {
    const positionAt = createFlightPath(plan.flights);
    const dronePosition = positionAt(showTime);
    return { dronePosition, droneTilt: createLeanNode(positionAt, dronePosition, showTime) };
  }, [plan, showTime]);
  const propellerAngle = useMemo(() => createPropellerAngleNode(showTime), [showTime]);

  return (
    <DroneSwarm
      count={isHeroAlone ? 1 : plan.flights.length}
      dronePosition={dronePosition}
      droneTilt={droneTilt}
      propellerAngle={propellerAngle}
      {...swarmProps}
    />
  );
}

/**
 * The propellers' turn in radians. Speed ramps up linearly, so the angle is the ramp's integral:
 * quadratic while spinning up, then linear at full speed.
 */
function createPropellerAngleNode(showTime: THREE.Node<"float">) {
  const { propellersStart, propellerSpinUp } = TIMELINE;
  const sinceStart = showTime.sub(propellersStart);
  const rampTime = clamp(sinceStart, 0, propellerSpinUp);
  const fullSpeedTime = max(sinceStart.sub(propellerSpinUp), 0);
  return rampTime.mul(rampTime).div(2 * propellerSpinUp).add(fullSpeedTime).mul(PROPELLER_SPEED);
}

type PositionAt = (time: THREE.Node<"float">) => THREE.Node<"vec3">;

/**
 * Each drone's position as a function of time: eased from its start to its grid spot, then from
 * the grid to its formation slot. Spinning slots circle their center and every slot hovers with
 * the giant drone the whole way.
 */
function createFlightPath(flights: Flight[]): PositionAt {
  // vec4 rather than vec3 because WGSL pads vec3 array elements to 16 bytes anyway, so the
  // spare w carries one extra value per drone.
  const startData = new Float32Array(flights.length * 4);
  const gridData = new Float32Array(flights.length * 4);
  const slotData = new Float32Array(flights.length * 4);
  const spinCenterData = new Float32Array(flights.length * 4);

  flights.forEach((flight, i) => {
    startData.set([...flight.start.toArray(), flight.arrivalStart], i * 4);
    gridData.set([...flight.gridSpot.toArray(), flight.arrivalEnd], i * 4);
    const { position, spin } = flight.slot;
    // w = 0 keeps stationary slots from turning.
    slotData.set([...position.toArray(), spin?.direction ?? 0], i * 4);
    spinCenterData.set([...(spin?.center.toArray() ?? [0, 0, 0]), flight.departure], i * 4);
  });

  const start = instancedArray(startData, "vec4").element(instanceIndex);
  const grid = instancedArray(gridData, "vec4").element(instanceIndex);
  const slot = instancedArray(slotData, "vec4").element(instanceIndex);
  const spinCenterAndDeparture = instancedArray(spinCenterData, "vec4").element(instanceIndex);
  const spinCenter = spinCenterAndDeparture.xyz;
  const departure = spinCenterAndDeparture.w;

  return (showTime) => {
    const tripProgress = clamp(showTime.sub(start.w).div(grid.w.sub(start.w)), 0, 1);
    // The hero's liftoff keeps its plain ease, which the camera following it matches.
    const arrivalProgress = select(
      instanceIndex.equal(0),
      smoothstep(start.w, grid.w, showTime),
      flyInProgress(tripProgress),
    );
    // Each drone gets its own phase per axis, so neighbors don't wander in step.
    const phase = float(instanceIndex);
    const wanderAxis = (waves: typeof HOVER_WANDER.x, axisOffset: number) =>
      waves
        .map(({ amplitude, speed }, wave) =>
          sin(showTime.mul(speed).add(phase.mul(1 + wave + axisOffset))).mul(amplitude),
        )
        .reduce((sum, wave) => sum.add(wave));
    const wander = vec3(
      wanderAxis(HOVER_WANDER.x, 0),
      wanderAxis(HOVER_WANDER.y, 2),
      wanderAxis(HOVER_WANDER.z, 4),
    );
    const gridPosition = mix(start.xyz, grid.xyz, arrivalProgress).add(wander.mul(arrivalProgress));

    const spinAngle = showTime.mul(FORMATION_PROPELLER_SPEED).mul(slot.w);
    const circlingSlot = rotate(slot.xyz.sub(spinCenter), vec3(0, spinAngle, 0)).add(spinCenter);
    const formationProgress = smoothstep(
      departure,
      departure.add(FORMATION_FLIGHT_DURATION),
      showTime,
    );
    return mix(gridPosition, hover(circlingSlot, showTime), formationProgress);
  };
}

/**
 * How far along its fly-in a drone is, from 0 to 1, given how much of the trip's time has passed.
 * Speed ramps smoothly up to cruise, holds, then ramps smoothly back down to zero. The ramps are
 * smoothsteps in speed, so acceleration never jumps and the drone settles rather than stopping
 * dead. Each ramp's distance is the integral of a smoothstep: x³ - x⁴/2.
 */
function flyInProgress(time: THREE.Node<"float">) {
  const { accelerationShare, brakingShare } = FLY_IN_MOTION;
  const rampDistance = (x: THREE.Node<"float">) => x.mul(x).mul(x).mul(float(1).sub(x.div(2)));
  const speedingUp = rampDistance(clamp(time.div(accelerationShare), 0, 1)).mul(accelerationShare);
  const cruising = clamp(time.sub(accelerationShare), 0, 1 - accelerationShare - brakingShare);
  const braking = float(0.5)
    .sub(rampDistance(clamp(float(1).sub(time).div(brakingShare), 0, 1)))
    .mul(brakingShare);
  return speedingUp.add(cruising).add(braking).mul(FLY_IN_CRUISE_FACTOR);
}

/**
 * How far each drone leans, as rotations about x and z. Velocity and acceleration come from
 * sampling the path a moment before and after now, so the lean always agrees with the path,
 * however its flights change. Only horizontal motion tilts a drone: climbing just takes more thrust.
 */
function createLeanNode(
  positionAt: PositionAt,
  position: THREE.Node<"vec3">,
  showTime: THREE.Node<"float">,
) {
  const { gravity, drag, maxAngle, smoothing } = FLIGHT_LEAN;
  const before = positionAt(showTime.sub(smoothing));
  const after = positionAt(showTime.add(smoothing));
  const velocity = after.sub(before).div(2 * smoothing);
  const acceleration = after.sub(position.mul(2)).add(before).div(smoothing * smoothing);

  const push = acceleration.add(velocity.mul(drag)).xz;
  const pushStrength = length(push);
  const angle = min(atan(pushStrength.div(gravity)), maxAngle);
  // Guards against dividing by zero when a drone is still.
  const direction = push.div(max(pushStrength, 1e-4));
  // Turning about +x tips the top toward +z, and turning about +z tips it toward -x.
  return vec3(direction.y.mul(angle), 0, direction.x.negate().mul(angle));
}

/**
 * Moves a formation slot with the giant drone as it hovers: a slow drift plus a lean. A real
 * drone tilts toward where it's accelerating, and on a sine drift acceleration peaks at the far
 * ends of the swing, pointing back toward the middle. So the lean follows the same sine as the
 * drift, tipping the top back toward center as the drone slows at each end.
 */
function hover(slotPosition: THREE.Node<"vec3">, showTime: THREE.Node<"float">) {
  const swingX = sin(showTime.mul(HOVER_DRIFT.x.speed));
  const swingY = sin(showTime.mul(HOVER_DRIFT.y.speed).add(1));
  const swingZ = sin(showTime.mul(HOVER_DRIFT.z.speed).add(2));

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
