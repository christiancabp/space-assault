import { describe, it, expect } from 'vitest';
import { wrapStarZ } from './starStream';

const RESET_Z = -100;
const DESPAWN_Z = 30;

/** Largest number of stars within `window` units of depth of each other. */
function largestDepthCluster(zs: number[], window = 0.5): number {
  const sorted = [...zs].sort((a, b) => a - b);
  let best = 1;
  let start = 0;
  for (let i = 0; i < sorted.length; i++) {
    while (sorted[i] - sorted[start] > window) start++;
    best = Math.max(best, i - start + 1);
  }
  return best;
}

/** 300 stars spread evenly through the stream, advanced by one frame step. */
function streamAfterStep(distance: number): number[] {
  const count = 300;
  const range = DESPAWN_Z - RESET_Z;
  return Array.from({ length: count }, (_, i) =>
    wrapStarZ(RESET_Z + (i / count) * range + distance, RESET_Z, DESPAWN_Z)
  );
}

describe('wrapStarZ', () => {
  it('leaves a star that has not passed the camera where it is', () => {
    expect(wrapStarZ(-40, RESET_Z, DESPAWN_Z)).toBe(-40);
    expect(wrapStarZ(DESPAWN_Z, RESET_Z, DESPAWN_Z)).toBe(DESPAWN_Z);
  });

  it('keeps the overshoot when a star passes the camera', () => {
    // 2 units past despawn -> 2 units past reset, not exactly on reset
    expect(wrapStarZ(DESPAWN_Z + 2, RESET_Z, DESPAWN_Z)).toBeCloseTo(RESET_Z + 2);
  });

  it('always lands inside the stream, even after a huge step', () => {
    // near layer (32 u/s) after the tab was hidden for a minute
    const z = wrapStarZ(DESPAWN_Z + 32 * 60, RESET_Z, DESPAWN_Z);
    expect(z).toBeGreaterThanOrEqual(RESET_Z);
    expect(z).toBeLessThan(DESPAWN_Z);
  });

  it('does not stack stars into a wall after one long frame', () => {
    // A 0.5 s hitch moves the near layer 16 units: with snap-to-reset, every
    // star in the last 16 units of the stream (~37 of 300) lands on one plane.
    expect(largestDepthCluster(streamAfterStep(32 * 0.5))).toBeLessThanOrEqual(3);
  });

  it('keeps stars staggered after the tab is hidden for 20 seconds', () => {
    // Snap-to-reset puts all 300 stars on the same plane here.
    expect(largestDepthCluster(streamAfterStep(32 * 20))).toBeLessThanOrEqual(3);
  });

  it('is a no-op for a degenerate range', () => {
    expect(wrapStarZ(50, 10, 10)).toBe(50);
  });
});
