import { describe, expect, it } from 'vitest';
import {
  boxesIntersect,
  boxesIntersectOrPassed,
  passedThroughZ,
  sweptZOverlap,
  sweptBoxesIntersect,
  type Hitbox,
} from './collisionMath';

// Shapes from the game: bullet 0.1 x 0.1 x 0.4, invader 1.2 deep
const bullet = (x: number, y: number, z: number): Hitbox => ({
  x,
  y,
  z,
  width: 0.1,
  height: 0.1,
  depth: 0.4,
});
const invader = (x: number, y: number, z: number): Hitbox => ({
  x,
  y,
  z,
  width: 1.2,
  height: 1.2,
  depth: 1.2,
});

describe('boxesIntersect (AABB)', () => {
  it('hits when the boxes overlap on all three axes', () => {
    expect(boxesIntersect(bullet(0, 0, 0), invader(0, 0, 0))).toBe(true);
    expect(boxesIntersect(bullet(0.6, 0.6, 0.7), invader(0, 0, 0))).toBe(true);
  });

  it('misses when any single axis is separated', () => {
    expect(boxesIntersect(bullet(0.7, 0, 0), invader(0, 0, 0))).toBe(false);
    expect(boxesIntersect(bullet(0, 0.7, 0), invader(0, 0, 0))).toBe(false);
    expect(boxesIntersect(bullet(0, 0, 0.9), invader(0, 0, 0))).toBe(false);
  });

  it('treats exactly touching faces as a miss', () => {
    // Half extents sum to 0.65 in x and 0.8 in z
    expect(boxesIntersect(bullet(0.65, 0, 0), invader(0, 0, 0))).toBe(false);
    expect(boxesIntersect(bullet(0, 0, 0.8), invader(0, 0, 0))).toBe(false);
  });

  it('is symmetric', () => {
    const a = bullet(0.3, -0.2, 0.5);
    const b = invader(0, 0, 0);
    expect(boxesIntersect(a, b)).toBe(boxesIntersect(b, a));
  });
});

describe('sweptZOverlap', () => {
  it('matches the plain depth test when nothing moved', () => {
    expect(sweptZOverlap(0, 0, 0.4, 0.5, 0.5, 1.2)).toBe(true);
    expect(sweptZOverlap(0, 0, 0.4, 0.79, 0.79, 1.2)).toBe(true);
    expect(sweptZOverlap(0, 0, 0.4, 0.8, 0.8, 1.2)).toBe(false);
    expect(sweptZOverlap(0, 0, 0.4, -2, -2, 1.2)).toBe(false);
  });

  it('catches a bullet that jumped clean over an invader in one frame', () => {
    // 0.1 s frame: bullet 40 u/s away from the player, diving invader 15 u/s
    // toward it = 5.5 units of closing distance against 0.8 of combined depth.
    // They are 2.75 apart before the frame and 2.75 apart (swapped) after it.
    expect(sweptZOverlap(-10, -14, 0.4, -12.75, -11.25, 1.2)).toBe(true);
  });

  it('never tunnels at 55 u/s and 0.1 s whatever the starting gap', () => {
    for (let gap = 0.81; gap < 5.5 - 0.81; gap += 0.01) {
      const bulletPrev = -10;
      const invaderPrev = bulletPrev - gap;
      // Sanity: no overlap at either end of the frame, so only the sweep sees it
      const bulletNow = bulletPrev - 4;
      const invaderNow = invaderPrev + 1.5;
      expect(Math.abs(bulletPrev - invaderPrev)).toBeGreaterThan(0.8);
      expect(Math.abs(bulletNow - invaderNow)).toBeGreaterThan(0.8);

      expect(
        sweptZOverlap(bulletPrev, bulletNow, 0.4, invaderPrev, invaderNow, 1.2)
      ).toBe(true);
    }
  });

  it('misses when the two never get within reach during the frame', () => {
    // Still approaching: 5 apart, then 1 apart
    expect(sweptZOverlap(-10, -12, 0.4, -15, -13, 1.2)).toBe(false);
    // Already past each other and separating
    expect(sweptZOverlap(-14, -18, 0.4, -12, -10.5, 1.2)).toBe(false);
  });

  it('hits when the frame ends in overlap (same as the old end-of-frame test)', () => {
    expect(sweptZOverlap(-10, -10.67, 0.4, -11.5, -11.25, 1.2)).toBe(true);
  });

  it('works when only one of the two moves (invader into a fixed ship)', () => {
    // Ship fixed at z=0 with 2 of depth; invader steps from -2.5 to +2.5
    expect(sweptZOverlap(0, 0, 2, -2.5, 2.5, 1.2)).toBe(true);
    // Invader steps but stops short
    expect(sweptZOverlap(0, 0, 2, -4, -2, 1.2)).toBe(false);
  });
});

describe('sweptBoxesIntersect', () => {
  it('is the plain AABB test when both are stationary', () => {
    const cases: Array<[Hitbox, Hitbox]> = [
      [bullet(0, 0, 0), invader(0, 0, 0)],
      [bullet(0.6, 0.6, 0.7), invader(0, 0, 0)],
      [bullet(0.7, 0, 0), invader(0, 0, 0)],
      [bullet(0, 0.7, 0), invader(0, 0, 0)],
      [bullet(0, 0, 0.9), invader(0, 0, 0)],
      [bullet(0.65, 0, 0), invader(0, 0, 0)],
    ];
    for (const [a, b] of cases) {
      expect(sweptBoxesIntersect(a, a.z, b, b.z)).toBe(boxesIntersect(a, b));
    }
  });

  it('registers the 55 u/s, 0.1 s tunnelling case as a hit', () => {
    const b = bullet(3, 2, -14);
    const e = invader(3, 2, -11.25);
    expect(boxesIntersect(b, e)).toBe(false); // the old test missed it
    expect(sweptBoxesIntersect(b, -10, e, -12.75)).toBe(true);
  });

  it('is a near miss when the paths cross in z but x is just outside', () => {
    // Half widths sum to 0.65
    const e = invader(3, 2, -11.25);
    expect(sweptBoxesIntersect(bullet(3.66, 2, -14), -10, e, -12.75)).toBe(false);
    expect(sweptBoxesIntersect(bullet(3.64, 2, -14), -10, e, -12.75)).toBe(true);
  });

  it('is a miss when the paths cross in z but y is just outside', () => {
    const e = invader(3, 2, -11.25);
    expect(sweptBoxesIntersect(bullet(3, 2.66, -14), -10, e, -12.75)).toBe(false);
  });
});

// Ship-sized box fixed at z=0 (2 deep) against a 1.2-deep invader: reach 1.6
const ship = (x: number, y: number): Hitbox => ({
  x,
  y,
  z: 0,
  width: 2,
  height: 2,
  depth: 2,
});

describe('passedThroughZ', () => {
  it('is true only when the two swapped sides without touching at either end', () => {
    expect(passedThroughZ(0, 0, 2, -2.5, 2.5, 1.2)).toBe(true);
    expect(passedThroughZ(0, 0, 2, 2.5, -2.5, 1.2)).toBe(true); // either direction
    expect(passedThroughZ(0, 0, 2, -1.6, 1.6, 1.2)).toBe(true); // touching faces count as apart
  });

  it('is false when either end of the frame overlaps', () => {
    expect(passedThroughZ(0, 0, 2, -2.5, 1, 1.2)).toBe(false); // ends inside
    expect(passedThroughZ(0, 0, 2, 1.5, 1.75, 1.2)).toBe(false); // starts inside, leaves
    expect(passedThroughZ(0, 0, 2, 0.5, 1, 1.2)).toBe(false); // inside throughout
  });

  it('is false when they stay on the same side', () => {
    expect(passedThroughZ(0, 0, 2, -4, -2, 1.2)).toBe(false);
    expect(passedThroughZ(0, 0, 2, 2, 4, 1.2)).toBe(false);
    expect(passedThroughZ(0, 0, 2, -2, -2, 1.2)).toBe(false); // nothing moved
  });
});

describe('boxesIntersectOrPassed', () => {
  it('is the plain AABB test when nothing moved', () => {
    const cases: Array<[Hitbox, Hitbox]> = [
      [ship(0, 0), invader(0, 0, 0)],
      [ship(0, 0), invader(1.5, 0, 1.5)],
      [ship(0, 0), invader(1.7, 0, 0)],
      [ship(0, 0), invader(0, 1.7, 0)],
      [ship(0, 0), invader(0, 0, 1.6)],
      [ship(0, 0), invader(0, 0, 1.59)],
    ];
    for (const [a, b] of cases) {
      expect(boxesIntersectOrPassed(a, a.z, b, b.z)).toBe(boxesIntersect(a, b));
    }
  });

  it('matches the end-of-frame test on every 60 fps step of a dive past the ship', () => {
    // 15 u/s at 60 fps = 0.25 per frame, far too slow to step over a 3.2 band
    const step = 15 / 60;
    for (let prev = -4; prev < 4; prev += step) {
      const now = invader(0, 0, prev + step);
      expect(boxesIntersectOrPassed(ship(0, 0), 0, now, prev)).toBe(
        boxesIntersect(ship(0, 0), now)
      );
    }
  });

  it('does not count an overlap that was only there at the start of the frame', () => {
    // Inside at 1.5, out at 1.75: the full sweep says hit, this must not
    const now = invader(0, 0, 1.75);
    expect(sweptBoxesIntersect(ship(0, 0), 0, now, 1.5)).toBe(true);
    expect(boxesIntersectOrPassed(ship(0, 0), 0, now, 1.5)).toBe(false);
  });

  it('counts an invader that stepped clean through, if x and y line up', () => {
    expect(boxesIntersectOrPassed(ship(0, 0), 0, invader(0, 0, 2.5), -2.5)).toBe(true);
    // Half widths sum to 1.6
    expect(boxesIntersectOrPassed(ship(0, 0), 0, invader(1.61, 0, 2.5), -2.5)).toBe(false);
    expect(boxesIntersectOrPassed(ship(0, 0), 0, invader(0, 1.61, 2.5), -2.5)).toBe(false);
  });
});
