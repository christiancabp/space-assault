/**
 * Landing ring math - how the "it will cross here" ring looks as its object
 * closes in. Pure (no three.js / React) so it can be unit-tested.
 */

export interface LandingRingPose {
  /** Where to put the ring relative to the moving object, so it sits on the plane */
  offsetZ: number;
  /** 0..1 - faint when the object is far, firm when it is about to arrive */
  opacity: number;
  /** Wide when far, tightening to 1 on arrival */
  scale: number;
  /** False once the object has passed the plane: nothing left to warn about */
  visible: boolean;
}

/**
 * @param z       the object's current z
 * @param launchZ the z it started from (sets what "far" means)
 * @param planeZ  the plane it is flying toward (the ship's z)
 */
export function landingRingPose(z: number, launchZ: number, planeZ: number): LandingRingPose {
  const remaining = planeZ - z;
  const flight = Math.max(planeZ - launchZ, 1);
  const closeness = Math.min(1, Math.max(0, 1 - remaining / flight));
  return {
    offsetZ: remaining,
    opacity: 0.25 + 0.6 * closeness,
    scale: 1.5 - 0.5 * closeness,
    visible: remaining > 0,
  };
}

/**
 * How brightly the ring lights the ship.
 *
 * Nothing until the object is within `range` of the plane, then rising
 * (squared, so it stays subtle until late) to `max` on arrival, and nothing
 * once it has passed.
 *
 * @param remaining distance still to fly to the plane (planeZ - z)
 */
export function ringLightIntensity(remaining: number, range: number, max: number): number {
  if (remaining <= 0 || remaining >= range || range <= 0) return 0;
  const closeness = 1 - remaining / range;
  return max * closeness * closeness;
}
