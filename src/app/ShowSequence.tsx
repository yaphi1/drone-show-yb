import { OrbitControls, useEnvironment } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { float, fog, rangeFogFactor, uniform } from "three/tsl";
import * as THREE from "three/webgpu";
import { useDroneParts } from "./Drone";
import { DroneShow, FORMATION_HEIGHT, GRID_HEIGHT, type ShowPlan, planShow } from "./DroneShow";
import { GridFloor } from "./GridFloor";
import type { ShowClock } from "./showClock";
import { TIMELINE, smoothstep } from "./showTimeline";

const DAWN_COLOR = new THREE.Color("#ffffff");
const NIGHT_COLOR = new THREE.Color("#000000");
/** Neutral at dawn, so the pale floor doesn't turn blue. */
const SUNLIGHT_COLOR = new THREE.Color("#ffffff");
/** Cool, dim moonlight so the scene reads as night and the glowing parts stand out. */
const MOONLIGHT_COLOR = new THREE.Color("#7fa8ff");
/** Environment lighting strength. Night is low so the glowing parts stand out. */
const DAWN_ENVIRONMENT_INTENSITY = 1;
const NIGHT_ENVIRONMENT_INTENSITY = 0.3;
/**
 * Where fog starts and turns solid, as multiples of the camera's distance from its focus point
 * plus a margin. Close up, it hides the drones waiting off to the sides and the floor's edges.
 * Zoomed out, it starts past the formation.
 */
const FOG_NEAR = { scale: 1.4, margin: 10 };
const FOG_FAR = { scale: 2.5, margin: 50 };

/**
 * The final view: low and back on a diagonal, so the giant drone shows two sides instead of one
 * flat face. Aimed a little below the formation, so the view tilts slightly up and the floor
 * fills the bottom of the frame. Far enough back that the nearest big propeller's top stays in
 * frame.
 */
const FINAL_CAMERA_DISTANCE = 90;
const FINAL_CAMERA_POSITION = new THREE.Vector3(
  FINAL_CAMERA_DISTANCE * Math.SQRT1_2,
  6,
  FINAL_CAMERA_DISTANCE * Math.SQRT1_2,
);
const FINAL_CAMERA_TARGET = new THREE.Vector3(0, FORMATION_HEIGHT - 5, 0);
/** Every shot looks from the same diagonal as the final view, so the camera only zooms and tilts. */
const CAMERA_AZIMUTH = Math.PI / 4;

type CameraShot = {
  time: number;
  target: THREE.Vector3;
  distance: number;
  /** Radians above the target. Negative looks up at it. */
  elevation: number;
};

/**
 * The opening sequence. One wireframe drone on a white dawn floor takes off, a scan turns it solid, then
 * night falls, its light comes on and the grid glows. The other drones fly in and gather in a
 * flat grid while the camera pulls back, then they all fly into the giant drone formation.
 * Orbit controls take over once the camera reaches the final view.
 *
 * Everything is a function of the clock's time, so pausing or seeking it, backwards too, shows the
 * show as it is at that moment.
 */
export function ShowSequence({ clock }: { clock: ShowClock }) {
  const parts = useDroneParts();
  const plan = useMemo(() => planShow(parts), [parts]);
  const cameraMoves = useMemo(() => planCameraMoves(plan), [plan]);
  // Both load up front, so switching from dawn to night never waits on a download.
  const dawnEnvironment = useEnvironment({ preset: "dawn" });
  const nightEnvironment = useEnvironment({ preset: "night" });
  const show = useMemo(
    () => ({
      cameraMoves,
      dawnEnvironment,
      nightEnvironment,
      fogColor: uniform(DAWN_COLOR.clone()),
      fogNear: uniform(0),
      fogFar: uniform(1),
      showTime: uniform(0),
      lightLevel: uniform(0),
      nightLevel: uniform(0),
      solidReveal: uniform(0),
      isCameraScripted: true,
    }),
    [cameraMoves, dawnEnvironment, nightEnvironment],
  );
  // Fog only covers lit color. Glow feeds bloom separately, so it has to fade by hand.
  const fogVisibility = useMemo(
    () => float(1).sub(rangeFogFactor(show.fogNear, show.fogFar)),
    [show],
  );
  const lightRef = useRef<THREE.DirectionalLight>(null);
  const [isRevealing, setIsRevealing] = useState(true);
  const [isHeroAlone, setIsHeroAlone] = useState(true);
  const [isCameraFree, setIsCameraFree] = useState(false);

  useEffect(() => clock.setEnd(plan.formationEnd), [clock, plan]);

  useFrame(({ scene, camera }, delta) => {
    const time = clock.tick(delta);
    showAt(show, scene, camera, time);
    lightRef.current?.color.lerpColors(SUNLIGHT_COLOR, MOONLIGHT_COLOR, show.nightLevel.value);
    // Seeking can move the time either way, so these flip back as well as forward.
    const shouldReveal = time < TIMELINE.solidRevealEnd;
    if (isRevealing !== shouldReveal) {
      setIsRevealing(shouldReveal);
    }
    const shouldHeroBeAlone = time < TIMELINE.flyInStart;
    if (isHeroAlone !== shouldHeroBeAlone) {
      setIsHeroAlone(shouldHeroBeAlone);
    }
    const shouldCameraBeFree = time >= getCameraEndTime(cameraMoves);
    if (isCameraFree !== shouldCameraBeFree) {
      setIsCameraFree(shouldCameraBeFree);
    }
  });

  return (
    <>
      <directionalLight ref={lightRef} position={[10, 20, 10]} intensity={0.6} />
      {isCameraFree && <OrbitControls target={FINAL_CAMERA_TARGET} />}
      <GridFloor night={show.nightLevel} fogVisibility={fogVisibility} />
      <DroneShow
        plan={plan}
        showTime={show.showTime}
        lightLevel={show.lightLevel}
        fogVisibility={fogVisibility}
        solidReveal={show.solidReveal}
        isRevealing={isRevealing}
        isHeroAlone={isHeroAlone}
      />
    </>
  );
}

type ShowState = {
  cameraMoves: CameraMove[];
  dawnEnvironment: THREE.Texture;
  nightEnvironment: THREE.Texture;
  fogColor: THREE.UniformNode<"color", THREE.Color>;
  fogNear: THREE.UniformNode<"float", number>;
  fogFar: THREE.UniformNode<"float", number>;
  showTime: THREE.UniformNode<"float", number>;
  lightLevel: THREE.UniformNode<"float", number>;
  nightLevel: THREE.UniformNode<"float", number>;
  solidReveal: THREE.UniformNode<"float", number>;
  /** Whether the scripted moves still own the camera, rather than orbit controls. */
  isCameraScripted: boolean;
};

/** Sets the scene to how it looks `time` seconds into the show. */
function showAt(show: ShowState, scene: THREE.Scene, camera: THREE.Camera, time: number) {
  const { cameraMoves } = show;
  show.showTime.value = time;

  const night = smoothstep(TIMELINE.nightStart, TIMELINE.nightEnd, time);
  const sky = scene.background instanceof THREE.Color ? scene.background : new THREE.Color();
  scene.background = sky.lerpColors(DAWN_COLOR, NIGHT_COLOR, night);
  // The environment maps swap at the darkest point of the transition, where neither shows.
  scene.environment = night < 0.5 ? show.dawnEnvironment : show.nightEnvironment;
  scene.environmentIntensity =
    night < 0.5
      ? THREE.MathUtils.lerp(DAWN_ENVIRONMENT_INTENSITY, 0, night * 2)
      : THREE.MathUtils.lerp(0, NIGHT_ENVIRONMENT_INTENSITY, night * 2 - 1);
  show.nightLevel.value = night;
  show.solidReveal.value = smoothstep(TIMELINE.solidRevealStart, TIMELINE.solidRevealEnd, time);
  show.lightLevel.value = smoothstep(TIMELINE.lightOnStart, TIMELINE.lightOnEnd, time);

  scene.fogNode ??= fog(show.fogColor, rangeFogFactor(show.fogNear, show.fogFar));
  show.fogColor.value.copy(sky);

  // Once the last shot is reached, orbit controls own the camera. Seeking past it in one jump
  // still lands the camera on the last shot first, so orbit controls start from the final view.
  const cameraEndTime = getCameraEndTime(cameraMoves);
  const isCameraScripted = time < cameraEndTime;
  if (isCameraScripted || show.isCameraScripted) {
    const { target, distance } = placeCamera(camera, cameraMoves, Math.min(time, cameraEndTime));
    show.fogNear.value = distance * FOG_NEAR.scale + FOG_NEAR.margin;
    show.fogFar.value = distance * FOG_FAR.scale + FOG_FAR.margin;
    camera.lookAt(target);
  }
  show.isCameraScripted = isCameraScripted;
}

/**
 * A camera move passes through its shots in one continuous motion: it eases in at the first shot
 * and out at the last, without stopping at the ones between. Between moves the camera holds still.
 */
type CameraMove = CameraShot[];

function getCameraEndTime(moves: CameraMove[]) {
  const lastMove = moves[moves.length - 1];
  return lastMove[lastMove.length - 1].time;
}

function planCameraMoves(plan: ShowPlan): CameraMove[] {
  const { heroSpot, formationEnd } = plan;
  const finalOffset = FINAL_CAMERA_POSITION.clone().sub(FINAL_CAMERA_TARGET);
  const closeUp = { distance: 0.5 };

  const followLiftoff: CameraMove = [
    { time: TIMELINE.liftoffStart, target: heroSpot.clone().setY(0.1), ...closeUp, elevation: 0.2 },
    {
      time: TIMELINE.liftoffEnd,
      target: heroSpot.clone().setY(GRID_HEIGHT + 0.05),
      ...closeUp,
      elevation: 0.15,
    },
  ];
  // One long pull back across both flights, so the audience slowly takes in how many drones
  // there are. It stays low over the grid, where fog hides the grid's edges, and only rises once
  // the drones leave the grid for the formation.
  const gridCenter = new THREE.Vector3(0, GRID_HEIGHT, 0);
  const zoomOut: CameraMove = [
    { ...followLiftoff[1], time: TIMELINE.zoomOutStart },
    { time: TIMELINE.lowPullBackStart, target: gridCenter, distance: 2.2, elevation: 0.31 },
    { time: TIMELINE.lowPullBackEnd, target: gridCenter, distance: 12, elevation: 0.15 },
    {
      time: TIMELINE.formingView,
      target: new THREE.Vector3(0, 12, 0),
      distance: 55,
      elevation: 0.2,
    },
    {
      time: formationEnd,
      target: FINAL_CAMERA_TARGET,
      distance: finalOffset.length(),
      elevation: Math.asin(finalOffset.y / finalOffset.length()),
    },
  ];
  return [followLiftoff, zoomOut];
}

/** Where the camera is in a shot, as numbers to interpolate. Distance is in log space, so a zoom from 1 to 90 units feels steady instead of rushing at the start. */
function shotValues({ target, distance, elevation }: CameraShot) {
  return [Math.log(distance), elevation, target.x, target.y, target.z];
}

const shotTarget = new THREE.Vector3();

function placeCamera(camera: THREE.Camera, moves: CameraMove[], time: number) {
  const move = moves.findLast((shots) => shots[0].time <= time) ?? moves[0];
  const ease = (t: number) => smoothstep(move[0].time, move[move.length - 1].time, t);
  const [logDistance, elevation, x, y, z] = interpolateMonotone(
    move.map((shot) => ease(shot.time)),
    move.map(shotValues),
    ease(time),
  );

  shotTarget.set(x, y, z);
  const distance = Math.exp(logDistance);
  camera.position.set(
    Math.cos(elevation) * Math.cos(CAMERA_AZIMUTH),
    Math.sin(elevation),
    Math.cos(elevation) * Math.sin(CAMERA_AZIMUTH),
  );
  camera.position.multiplyScalar(distance).add(shotTarget);
  return { target: shotTarget, distance };
}

/**
 * Passes through every key with a smooth speed, never overshooting between keys (a monotone
 * cubic, Fritsch–Carlson). Each key has several values, interpolated independently. `at` and
 * `keys` must increase.
 */
function interpolateMonotone(keys: number[], values: number[][], at: number) {
  const last = keys.length - 1;
  if (at <= keys[0]) return values[0];
  if (at >= keys[last]) return values[last];
  const i = keys.findIndex((key) => key > at) - 1;

  const widths = keys.slice(1).map((key, k) => key - keys[k]);
  const h = widths[i];
  const t = (at - keys[i]) / h;

  return values[0].map((_, channel) => {
    const slopes = widths.map((width, k) => (values[k + 1][channel] - values[k][channel]) / width);
    const tangent = (k: number) => {
      if (k === 0) return slopes[0];
      if (k === last) return slopes[last - 1];
      const [before, after] = [slopes[k - 1], slopes[k]];
      if (before * after <= 0) return 0;
      const w1 = 2 * widths[k] + widths[k - 1];
      const w2 = widths[k] + 2 * widths[k - 1];
      return (w1 + w2) / (w1 / before + w2 / after);
    };
    const [p0, p1] = [values[i][channel], values[i + 1][channel]];
    const [m0, m1] = [tangent(i) * h, tangent(i + 1) * h];
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * p0 + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * p1 + (t3 - t2) * m1
    );
  });
}
