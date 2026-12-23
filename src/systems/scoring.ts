/**
 * Scoring - streak multiplier and intercept bonus
 *
 * Pure rules, no stores / React / three: gameStore applies them at the one
 * bullet-kill site and the tests cover the tier boundaries directly.
 *
 * - Streak: consecutive bullet kills. gameStore resets it on a leak or a hit.
 * - Multiplier: 1 + floor(streak / killsPerTier), capped at maxMultiplier,
 *   where the streak already counts the kill being scored.
 * - Intercept: a kill on an invader that has started its dive pays
 *   interceptMultiplier on top.
 *
 * All numbers come from GAME_CONFIG.SCORING / POINTS_PER_ENEMY.
 */

import { GAME_CONFIG } from '../config/gameConfig';

const { SCORING } = GAME_CONFIG;

export interface KillScore {
  points: number; // Points this kill is worth, bonus included
  streak: number; // Streak after the kill
  multiplier: number; // Streak multiplier applied (without the intercept factor)
  tierUp: boolean; // True only on the kill that reaches a higher multiplier
}

/** Multiplier earned by a streak of this many kills (x1 with no streak). */
export function multiplierForStreak(streak: number): number {
  return Math.min(SCORING.maxMultiplier, 1 + Math.floor(streak / SCORING.killsPerTier));
}

/** Score one bullet kill, given the streak before it. */
export function scoreKill(streakBefore: number, intercept: boolean): KillScore {
  const streak = streakBefore + 1;
  const multiplier = multiplierForStreak(streak);
  const bonus = intercept ? SCORING.interceptMultiplier : 1;

  return {
    points: GAME_CONFIG.POINTS_PER_ENEMY * multiplier * bonus,
    streak,
    multiplier,
    tierUp: multiplier > multiplierForStreak(streakBefore),
  };
}

/**
 * True from the multiplier the HUD badge appears at (x2). Below it there is no
 * streak on show, so breaking one is not a STREAK LOST either.
 */
export function hasStreakBadge(multiplier: number): boolean {
  return multiplier >= SCORING.badgeMinMultiplier;
}

/** Playback-rate factor for the kill explosion: higher pitch on a hotter streak. */
export function killPitchRate(multiplier: number): number {
  return Math.min(SCORING.maxPitchRate, 1 + (multiplier - 1) * SCORING.pitchStepPerTier);
}
