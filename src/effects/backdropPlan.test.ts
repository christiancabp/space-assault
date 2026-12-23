import { describe, expect, it } from 'vitest';
import { GAME_CONFIG } from '../config';
import {
  pickIn,
  planPlanetPass,
  planShootingStar,
  planetHasPassed,
  planetLongestSeconds,
  planetNearness,
  planetPose,
  planetSizeOnFrame,
  ringTrail,
  shootingStarDistance,
  shootingStarGlow,
} from './backdropPlan';

const B = GAME_CONFIG.BACKDROP;

/**
 * A small seeded generator (mulberry32), so a failure can be reproduced. It
 * mixes the seed well: neighbouring seeds give unrelated first draws, which a
 * plain linear generator does not.
 */
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

describe('pickIn', () => {
  it('covers the range and never leaves it', () => {
    expect(pickIn({ min: 2, max: 6 }, () => 0)).toBe(2);
    expect(pickIn({ min: 2, max: 6 }, () => 0.5)).toBe(4);
    expect(pickIn({ min: 2, max: 6 }, () => 1)).toBe(6);
    expect(pickIn({ min: 2, max: 6 }, () => 7)).toBe(6);
  });
});

describe('planPlanetPass', () => {
  it('keeps every planet inside its configured limits', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const pass = planPlanetPass(seeded(seed));
      const P = B.planets;
      expect([-1, 1]).toContain(pass.side);
      expect(pass.startRadius).toBeGreaterThanOrEqual(P.startRadius.min);
      expect(pass.startRadius).toBeLessThanOrEqual(P.startRadius.max);
      expect(pass.offsetX).toBeGreaterThanOrEqual(P.startOffsetX.min);
      expect(pass.offsetX).toBeLessThanOrEqual(P.startOffsetX.max);
      expect(pass.offsetY).toBeGreaterThanOrEqual(P.startOffsetY.min);
      expect(pass.offsetY).toBeLessThanOrEqual(P.startOffsetY.max);
      expect(pass.seconds).toBeGreaterThanOrEqual(P.passSeconds.min);
      expect(pass.seconds).toBeLessThanOrEqual(P.passSeconds.max);
      expect(P.palettes.map((p) => p[0])).toContain(pass.palette[0]);
    }
  });

  it('uses both sides and sometimes rings, over many planets', () => {
    const passes = Array.from({ length: 300 }, (_, i) => planPlanetPass(seeded(i + 1)));
    const left = passes.filter((p) => p.side === -1).length;
    const ringed = passes.filter((p) => p.ringed).length;
    expect(left).toBeGreaterThan(90);
    expect(left).toBeLessThan(210);
    expect(ringed).toBeGreaterThan(60);
    expect(ringed).toBeLessThan(180);
  });

  it('is the same planet for the same random draws', () => {
    expect(planPlanetPass(seeded(42))).toEqual(planPlanetPass(seeded(42)));
  });

  it('only uses cool, muted colours (amber is reserved for enemy fire)', () => {
    for (const palette of B.planets.palettes) {
      for (const colour of palette) {
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
        expect(r).toBeLessThanOrEqual(Math.max(g, b));
        expect(Math.max(r, g, b)).toBeLessThanOrEqual(0xc8);
      }
    }
    // dim enough that the bloom pass leaves it alone
    expect(B.planets.brightness).toBeLessThan(GAME_CONFIG.BLOOM.luminanceThreshold + 0.1);
  });
});

describe('planetNearness', () => {
  const pass = planPlanetPass(seeded(7));

  it('starts at 1 and has grown by the configured factor after the pass time', () => {
    expect(planetNearness(pass, 0)).toBe(1);
    expect(planetNearness(pass, pass.seconds)).toBeCloseTo(B.planets.grownBy, 6);
  });

  it('only ever grows: we fly toward it, it never recedes', () => {
    let last = 0;
    for (let t = 0; t <= pass.seconds * 1.3; t += pass.seconds / 200) {
      const now = planetNearness(pass, t);
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
    }
  });

  it('grows at a steady rate: equal stretches of time multiply its size equally', () => {
    // The owner asked for a planet that keeps getting bigger the whole way.
    // A steady-speed approach (1 / (1 - t / T)) fails this: flat, then a rush.
    const step = pass.seconds / 10;
    const firstStep = planetNearness(pass, step) / planetNearness(pass, 0);
    for (let i = 1; i < 10; i++) {
      const ratio = planetNearness(pass, (i + 1) * step) / planetNearness(pass, i * step);
      expect(ratio).toBeCloseTo(firstStep, 6);
    }
    expect(firstStep).toBeGreaterThan(1.1);
  });

  it('is plainly bigger within the first minute, for every planet', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const p = planPlanetPass(seeded(seed));
      expect(planetNearness(p, 30)).toBeGreaterThan(1.2);
      expect(planetNearness(p, 60)).toBeGreaterThan(1.5);
    }
  });

  it('stays finite however long it is left', () => {
    for (const t of [pass.seconds * 1.33, pass.seconds * 2, 1e9, Infinity]) {
      const n = planetNearness(pass, t);
      expect(Number.isFinite(n)).toBe(true);
      expect(n).toBeLessThanOrEqual(B.planets.maxNearness);
    }
    expect(planetNearness(pass, -5)).toBe(1);
  });
});

describe('planetPose', () => {
  it('starts small, close to where we are heading, and grows as it slides outward', () => {
    for (let seed = 1; seed <= 120; seed++) {
      const pass = planPlanetPass(seeded(seed));
      const start = planetPose(pass, 0);
      expect(start.radius).toBeCloseTo(pass.startRadius);
      expect(start.x).toBeCloseTo(pass.side * pass.offsetX);
      expect(start.y).toBeCloseTo(pass.offsetY);

      let last = start;
      for (let t = pass.seconds / 20; t <= pass.seconds; t += pass.seconds / 20) {
        const now = planetPose(pass, t);
        expect(now.radius).toBeGreaterThan(last.radius); // bigger: nearer
        expect(Math.abs(now.x)).toBeGreaterThan(Math.abs(last.x)); // further out
        expect(now.y).toBeGreaterThanOrEqual(last.y); // never back toward the ship
        expect(Math.sign(now.x)).toBe(pass.side); // never crosses the middle
        last = now;
      }
    }
  });

  it('ends up several times bigger than it started', () => {
    const pass = planPlanetPass(seeded(11));
    const end = planetPose(pass, pass.seconds);
    expect(end.radius / pass.startRadius).toBeCloseTo(B.planets.grownBy, 6);
    expect(end.radius).toBeGreaterThan(0.3); // a third of the frame's half-height or more
  });

  it('keeps clear of the lanes: it is never over the middle of the view', () => {
    // Invaders arrive within about 0.18 half-widths of where we are heading
    for (let seed = 1; seed <= 200; seed++) {
      const pass = planPlanetPass(seeded(seed));
      for (const t of [0, 0.2, 0.5, 0.8, 1].map((f) => f * pass.seconds)) {
        const pose = planetPose(pass, t);
        // widest screen it has to work on: radius counts for the least there
        const radiusInWidths = pose.radius / 2.4;
        expect(Math.abs(pose.x) - radiusInWidths).toBeGreaterThan(0.18);
      }
    }
  });

  it('fades in over the first seconds instead of popping into view', () => {
    const pass = planPlanetPass(seeded(5));
    expect(planetPose(pass, 0).fade).toBe(0);
    expect(planetPose(pass, B.planets.fadeInSeconds / 2).fade).toBeCloseTo(0.5);
    expect(planetPose(pass, B.planets.fadeInSeconds).fade).toBe(1);
    expect(planetPose(pass, pass.seconds).fade).toBe(1);
  });

  it('fades back out before the growth cap, so it never blinks out while in view', () => {
    const pass = planPlanetPass(seeded(5));
    const end = planetLongestSeconds(pass);
    expect(planetNearness(pass, end)).toBeCloseTo(B.planets.maxNearness, 6);
    expect(planetPose(pass, end - B.planets.fadeInSeconds).fade).toBeCloseTo(1);
    expect(planetPose(pass, end - B.planets.fadeInSeconds / 2).fade).toBeCloseTo(0.5);
    expect(planetPose(pass, end).fade).toBeCloseTo(0);
    expect(planetPose(pass, end + 30).fade).toBe(0);
    // ...and that is well after the planned pass, not during it
    expect(end).toBeGreaterThan(pass.seconds + B.planets.fadeInSeconds);
  });
});

describe('planetSizeOnFrame', () => {
  it('is full size on a wide frame and sized by the width on a narrow one', () => {
    expect(planetSizeOnFrame(2.3)).toBe(1);
    expect(planetSizeOnFrame(16 / 9)).toBe(1);
    expect(planetSizeOnFrame(1.2)).toBe(1);
    expect(planetSizeOnFrame(0.6)).toBeCloseTo(0.5);
    // the same share of the width on any narrow frame
    expect(planetSizeOnFrame(0.46) / 0.46).toBeCloseTo(planetSizeOnFrame(0.75) / 0.75);
    expect(planetSizeOnFrame(0)).toBeGreaterThan(0);
  });
});

describe('planetHasPassed', () => {
  const centre = { x: 0, y: 0.45 };
  const pass = planPlanetPass(seeded(9));

  it('is in view at the start and for most of the pass', () => {
    expect(planetHasPassed(planetPose(pass, 0), centre, 1.43)).toBe(false);
    expect(planetHasPassed(planetPose(pass, pass.seconds * 0.5), centre, 1.43)).toBe(false);
  });

  it('is only gone once the whole disc is outside the frame', () => {
    const edgeOn = { x: 1.2, y: 0, radius: 0.5, nearness: 3, fade: 1 };
    // centre is outside the right edge, but half the disc still shows
    expect(planetHasPassed(edgeOn, { x: 0, y: 0 }, 1)).toBe(false);
    expect(planetHasPassed({ ...edgeOn, x: 1.6 }, { x: 0, y: 0 }, 1)).toBe(true);
    // off the top
    expect(planetHasPassed({ ...edgeOn, x: 0.5, y: 1.6 }, { x: 0, y: 0 }, 1)).toBe(true);
    expect(planetHasPassed({ ...edgeOn, x: 0.5, y: 1.4 }, { x: 0, y: 0 }, 1)).toBe(false);
  });

  it('every planet does leave, on a wide screen and on a phone', () => {
    for (const aspect of [0.46, 1, 1.43, 2.3]) {
      for (let seed = 1; seed <= 80; seed++) {
        const p = planPlanetPass(seeded(seed));
        let gone = false;
        const longest = planetLongestSeconds(p);
        // up to just past the growth cap, which is the latest any planet goes
        for (let step = 0; step <= 202 && !gone; step++) {
          gone = planetHasPassed(planetPose(p, (longest * step) / 200), centre, aspect);
        }
        expect(gone).toBe(true);
      }
    }
  });

  it('takes a long time: still in view after a minute and a half', () => {
    for (let seed = 1; seed <= 80; seed++) {
      const p = planPlanetPass(seeded(seed));
      expect(planetHasPassed(planetPose(p, 90), centre, 1.43)).toBe(false);
    }
  });
});

describe('ringTrail', () => {
  it('is whole while the planet is in view, then thins out to nothing', () => {
    const seconds = B.planets.ringTrailSeconds;
    expect(ringTrail(-3)).toBe(1);
    expect(ringTrail(0)).toBe(1);
    expect(ringTrail(seconds / 2)).toBeCloseTo(0.5);
    expect(ringTrail(seconds)).toBe(0);
    expect(ringTrail(seconds * 10)).toBe(0);
    // a few seconds: long enough not to blink, short enough not to linger
    expect(seconds).toBeGreaterThanOrEqual(3);
    expect(seconds).toBeLessThanOrEqual(15);
  });
});

describe('shooting stars', () => {
  it('start in the upper sky and always fall', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const star = planShootingStar(seeded(seed));
      expect(star.y0).toBeGreaterThan(0);
      expect(star.y0).toBeLessThan(1);
      expect(Math.abs(star.x0)).toBeLessThan(1);
      expect(star.dirY).toBeLessThan(0);
      expect(Math.hypot(star.dirX, star.dirY)).toBeCloseTo(1, 6);
      // a slant, never straight down or dead level
      expect(Math.abs(star.dirX)).toBeGreaterThan(0.6);
      expect(Math.abs(star.dirY)).toBeGreaterThan(0.2);
      const S = B.shootingStars;
      expect(star.seconds).toBeGreaterThanOrEqual(S.durationSeconds.min);
      expect(star.seconds).toBeLessThanOrEqual(S.durationSeconds.max);
    }
  });

  it('fly their full distance, quickly at first', () => {
    const star = planShootingStar(seeded(3));
    expect(shootingStarDistance(star, 0)).toBe(0);
    expect(shootingStarDistance(star, 1)).toBeCloseTo(star.travel);
    expect(shootingStarDistance(star, 0.5)).toBeGreaterThan(star.travel * 0.5);
    expect(shootingStarDistance(star, 5)).toBeCloseTo(star.travel);
  });

  it('flare up and fade out, dark before and after', () => {
    expect(shootingStarGlow(0)).toBe(0);
    expect(shootingStarGlow(1)).toBe(0);
    expect(shootingStarGlow(-1)).toBe(0);
    expect(shootingStarGlow(2)).toBe(0);
    expect(shootingStarGlow(0.15)).toBeCloseTo(1);
    expect(shootingStarGlow(0.07)).toBeLessThan(1);
    expect(shootingStarGlow(0.6)).toBeLessThan(shootingStarGlow(0.3));
    for (let t = 0; t <= 1; t += 0.01) {
      expect(shootingStarGlow(t)).toBeGreaterThanOrEqual(0);
      expect(shootingStarGlow(t)).toBeLessThanOrEqual(1);
    }
  });

  it('are rare: never more often than every few seconds', () => {
    expect(B.shootingStars.everySeconds.min).toBeGreaterThanOrEqual(4);
  });
});
