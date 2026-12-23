import { describe, expect, it } from 'vitest';
import { GAME_CONFIG } from '../config';
import { fadeStep, lookForSector, shortestHueTurn } from './atmosphereLook';

const looks = GAME_CONFIG.ATMOSPHERE.looks;

describe('lookForSector', () => {
  it('gives sector 1 the original look (no hue shift, the original tint)', () => {
    const first = lookForSector(1);
    expect(first).toBe(looks[0]);
    expect(first.nebulaHueDeg).toBe(0);
    expect(first.nebulaTint).toBe('#9a9db8');
    expect(first.fog).toBe('#000008');
  });

  it('walks the list one sector at a time and cycles', () => {
    for (let n = 1; n <= looks.length; n++) expect(lookForSector(n)).toBe(looks[n - 1]);
    expect(lookForSector(looks.length + 1)).toBe(looks[0]);
    expect(lookForSector(looks.length * 3 + 2)).toBe(looks[1]);
  });

  it('changes the look at every sector boundary', () => {
    for (let n = 1; n < 40; n++) expect(lookForSector(n + 1)).not.toBe(lookForSector(n));
  });

  it('falls back to the first look for a nonsense sector', () => {
    expect(lookForSector(0)).toBe(looks[0]);
    expect(lookForSector(-3)).toBe(looks[0]);
    expect(lookForSector(2.9)).toBe(looks[1]);
  });

  it('keeps every look cool: no red, pink or orange backdrop', () => {
    // The nebula texture is teal (hue ~180). A rotation between -60 and 70
    // keeps it between green and violet; beyond that it turns pink, red or
    // orange, which was hard on the eyes and clashes with amber enemy fire.
    for (const look of looks) {
      expect(look.nebulaHueDeg).toBeGreaterThanOrEqual(-60);
      expect(look.nebulaHueDeg).toBeLessThanOrEqual(70);
      // and the two coloured lights are not red-dominant either
      for (const light of [look.rim, look.accent]) {
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(light.slice(i, i + 2), 16));
        expect(r).toBeLessThanOrEqual(Math.max(g, b));
      }
    }
  });

  it('keeps the nebula tint on the dark side', () => {
    for (const look of looks) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(look.nebulaTint.slice(i, i + 2), 16));
      expect(Math.max(r, g, b)).toBeLessThanOrEqual(0xc8);
    }
  });

  it('every look is a complete, valid set of colours', () => {
    const hex = /^#[0-9a-f]{6}$/i;
    for (const look of looks) {
      for (const colour of [look.nebulaTint, look.fog, look.rim, look.accent]) expect(colour).toMatch(hex);
      expect(Math.abs(look.nebulaHueDeg)).toBeLessThanOrEqual(180);
      // fog stays near black so distant invaders still fade into darkness
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(look.fog.slice(i, i + 2), 16));
      expect(Math.max(r, g, b)).toBeLessThanOrEqual(16);
    }
  });
});

describe('fadeStep', () => {
  it('is zero when no time passes and never overshoots', () => {
    expect(fadeStep(1.1, 0)).toBe(0);
    expect(fadeStep(1.1, -1)).toBe(0);
    expect(fadeStep(1.1, 1000)).toBeLessThanOrEqual(1);
    expect(fadeStep(0, 1)).toBe(0);
  });

  it('covers the same ground in one long frame as in many short ones', () => {
    const rate = 1.1;
    let remaining = 1;
    for (let i = 0; i < 60; i++) remaining *= 1 - fadeStep(rate, 1 / 60);
    expect(remaining).toBeCloseTo(1 - fadeStep(rate, 1), 6);
  });

  it('is gentle: still under way after a second, settled within several', () => {
    const after = (seconds: number) => {
      let remaining = 1;
      for (let i = 0; i < seconds * 60; i++) {
        remaining *= 1 - fadeStep(GAME_CONFIG.ATMOSPHERE.fadeRate, 1 / 60);
      }
      return remaining;
    };
    expect(after(1)).toBeGreaterThan(0.35); // no sudden jump of colour
    expect(after(7)).toBeLessThan(0.05);
  });
});

describe('shortestHueTurn', () => {
  it('goes the short way round the wheel', () => {
    expect(shortestHueTurn(0, 62)).toBe(62);
    expect(shortestHueTurn(62, 0)).toBe(-62);
    expect(shortestHueTurn(172, -52)).toBe(136);
    expect(shortestHueTurn(-52, 118)).toBe(170);
    expect(shortestHueTurn(350, 10)).toBe(20);
    expect(shortestHueTurn(10, 350)).toBe(-20);
  });

  it('is zero for the same hue however it is written', () => {
    expect(shortestHueTurn(118, 118)).toBe(0);
    expect(shortestHueTurn(0, 360)).toBe(0);
    expect(shortestHueTurn(-180, 180)).toBe(0);
  });

  it('never turns more than half the wheel', () => {
    for (let from = -360; from <= 360; from += 17) {
      for (let to = -360; to <= 360; to += 23) {
        const turn = shortestHueTurn(from, to);
        expect(Math.abs(turn)).toBeLessThanOrEqual(180);
        // and it really lands on the target hue
        expect((((from + turn - to) % 360) + 360) % 360).toBeCloseTo(0, 6);
      }
    }
  });
});
