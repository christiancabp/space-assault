import { describe, expect, it } from 'vitest';
import { hasStreakBadge, killPitchRate, multiplierForStreak, scoreKill } from './scoring';
import { GAME_CONFIG } from '../config/gameConfig';

const BASE = GAME_CONFIG.POINTS_PER_ENEMY;

/** Score the nth consecutive kill of a streak (1-based). */
const nthKill = (n: number, intercept = false) => scoreKill(n - 1, intercept);

describe('scoring config', () => {
  it('has the values the expectations below are written against', () => {
    // A retune should fail here first, not as a wall of arithmetic mismatches
    expect(BASE).toBe(100);
    expect(GAME_CONFIG.SCORING.killsPerTier).toBe(4);
    expect(GAME_CONFIG.SCORING.maxMultiplier).toBe(8);
    expect(GAME_CONFIG.SCORING.interceptMultiplier).toBe(2);
    expect(GAME_CONFIG.SCORING.pitchStepPerTier).toBe(0.05);
    expect(GAME_CONFIG.SCORING.maxPitchRate).toBe(1.35);
    expect(GAME_CONFIG.SCORING.badgeMinMultiplier).toBe(2);
  });
});

describe('multiplierForStreak', () => {
  it('is x1 with no streak', () => {
    expect(multiplierForStreak(0)).toBe(1);
  });

  it.each([
    [1, 1],
    [3, 1],
    [4, 2],
    [7, 2],
    [8, 3],
    [27, 7],
    [28, 8],
    [100, 8],
  ])('a streak of %i earns x%i', (streak, multiplier) => {
    expect(multiplierForStreak(streak)).toBe(multiplier);
  });

  it('never goes past the cap', () => {
    for (let streak = 0; streak <= 500; streak++) {
      expect(multiplierForStreak(streak)).toBeLessThanOrEqual(8);
    }
    expect(multiplierForStreak(1_000_000)).toBe(8);
  });
});

describe('scoreKill', () => {
  it.each([
    [3, 1, 100],
    [4, 2, 200],
    [7, 2, 200],
    [8, 3, 300],
    [28, 8, 800],
    [100, 8, 800],
  ])('kill %i of a streak pays x%i = %i', (n, multiplier, points) => {
    const result = nthKill(n);
    expect(result.multiplier).toBe(multiplier);
    expect(result.points).toBe(points);
  });

  it('the multiplier counts the kill being scored', () => {
    // Three kills banked: the fourth is the one that pays x2, not the fifth
    expect(scoreKill(3, false).points).toBe(200);
  });

  it('extends the streak by one', () => {
    expect(scoreKill(0, false).streak).toBe(1);
    expect(scoreKill(41, false).streak).toBe(42);
    expect(scoreKill(41, true).streak).toBe(42); // an intercept is still one kill
  });

  it.each([
    [1, 200], // x1
    [4, 400], // x2
    [8, 600], // x3
    [16, 1000], // x5
    [28, 1600], // x8 (cap)
    [100, 1600],
  ])('an intercept on kill %i pays double: %i', (n, points) => {
    const plain = nthKill(n);
    const intercept = nthKill(n, true);
    expect(intercept.points).toBe(points);
    expect(intercept.points).toBe(plain.points * 2);
    // The bonus is on the points only; the multiplier reported is the streak's
    expect(intercept.multiplier).toBe(plain.multiplier);
  });

  it('flags a tier-up only on the kill that crosses into a new tier', () => {
    const tierUps: number[] = [];
    for (let n = 1; n <= 40; n++) {
      if (nthKill(n).tierUp) tierUps.push(n);
    }
    // x2 at 4, x3 at 8 ... x8 at 28; nothing after the cap
    expect(tierUps).toEqual([4, 8, 12, 16, 20, 24, 28]);
  });

  it('an intercept does not change when the tier-up happens', () => {
    expect(nthKill(3, true).tierUp).toBe(false);
    expect(nthKill(4, true).tierUp).toBe(true);
    expect(nthKill(5, true).tierUp).toBe(false);
  });
});

describe('killPitchRate', () => {
  it('is unchanged at x1 and rises 0.05 per tier', () => {
    expect(killPitchRate(1)).toBe(1);
    expect(killPitchRate(2)).toBeCloseTo(1.05, 10);
    expect(killPitchRate(5)).toBeCloseTo(1.2, 10);
  });

  it('is capped at 1.35', () => {
    expect(killPitchRate(8)).toBeCloseTo(1.35, 10);
    expect(killPitchRate(8)).toBeLessThanOrEqual(1.35);
    expect(killPitchRate(50)).toBe(1.35);
  });
});

describe('hasStreakBadge', () => {
  it('is false at x1: kills 1-3 show no badge and have no streak to lose', () => {
    expect(hasStreakBadge(1)).toBe(false);
    expect(hasStreakBadge(multiplierForStreak(0))).toBe(false);
    expect(hasStreakBadge(multiplierForStreak(3))).toBe(false);
  });

  it('is true from x2 up to the cap', () => {
    expect(hasStreakBadge(2)).toBe(true);
    expect(hasStreakBadge(multiplierForStreak(4))).toBe(true);
    expect(hasStreakBadge(8)).toBe(true);
  });
});
