/**
 * Star stream math - where a star goes after it passes the camera.
 *
 * Kept pure (no three.js / React) so it can be unit-tested.
 */

/**
 * Wrap a star's z back into [resetZ, despawnZ) once it has passed despawnZ,
 * keeping however far it overshot.
 *
 * Snapping every passed star to exactly resetZ looks fine at a steady frame
 * rate, but on one long frame (a re-render hitch, a shader compile, the tab
 * coming back from the background) every star that crossed during that frame
 * lands on the same plane. They all move at the layer's speed and reset at the
 * same point, so they stay a "wall" for the rest of the session. Wrapping by
 * the range preserves each star's spacing no matter how large the step is.
 */
export function wrapStarZ(z: number, resetZ: number, despawnZ: number): number {
  const range = despawnZ - resetZ;
  if (range <= 0 || z <= despawnZ) return z;
  return resetZ + ((z - resetZ) % range);
}
