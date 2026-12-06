/**
 * When each fixed step of the show happens, in seconds since the show first renders. Steps whose
 * timing depends on how many drones there are (the fly-in and the formation) come from the
 * show plan instead.
 */
export const TIMELINE = {
  /** The drones' propellers start turning, reaching full speed `propellerSpinUp` seconds later. */
  propellersStart: 1.5,
  propellerSpinUp: 1.5,
  /** The first drone rises off the floor. */
  liftoffStart: 3,
  liftoffEnd: 7.5,
  /** A scan line sweeps across the drone, turning it from wireframe to solid. */
  solidRevealStart: 11.5,
  solidRevealEnd: 13.5,
  /** The white dawn fades to black night and the grid starts glowing. */
  nightStart: 15.5,
  nightEnd: 18.5,
  lightOnStart: 18.5,
  lightOnEnd: 19.5,
  /**
   * The other drones start flying in from the sides. They start far out in the fog, so the first
   * ones only come into view about 6 seconds later, while the camera is still close on the hero.
   */
  flyInStart: 14,
  /** The camera starts pulling back from the hero to take in the arriving drones. */
  zoomOutStart: 22.5,
  /**
   * The camera keeps pulling back but stays low over the grid between these, so the grid seems to
   * stretch to the horizon. It rises toward the formation after `lowPullBackEnd`, as the drones
   * leave the grid.
   */
  lowPullBackStart: 37,
  lowPullBackEnd: 55,
  /**
   * The camera passes through a wide, raised view while the giant propellers form, so their detail
   * is in frame, before settling into the final view.
   */
  formingView: 61,
} as const;

/** 0 before `start`, 1 after `end`, eased in between. Matches TSL's `smoothstep`. */
export function smoothstep(start: number, end: number, value: number) {
  const progress = Math.min(Math.max((value - start) / (end - start), 0), 1);
  return progress * progress * (3 - 2 * progress);
}
