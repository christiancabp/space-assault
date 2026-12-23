/**
 * Atmosphere - which look a sector has, and how one look melts into the next
 *
 * Pure (no three.js / React) so it can be unit-tested. The scene side is
 * Atmosphere.tsx, which applies these values to the nebula, fog and lights.
 */

import { GAME_CONFIG } from '../config';

export type AtmosphereLook = (typeof GAME_CONFIG.ATMOSPHERE.looks)[number];

/** The look for sector n (1-based): the list cycles, so every sector has one. */
export function lookForSector(sector: number): AtmosphereLook {
  const looks = GAME_CONFIG.ATMOSPHERE.looks;
  const n = Math.max(1, Math.floor(sector));
  return looks[(n - 1) % looks.length];
}

/**
 * Fraction of the remaining distance to cover this frame so that a fade moves
 * at `rate` per second whatever the frame rate (exponential ease).
 */
export function fadeStep(rate: number, deltaSeconds: number): number {
  if (deltaSeconds <= 0 || rate <= 0) return 0;
  return 1 - Math.exp(-rate * deltaSeconds);
}

/**
 * The signed turn (degrees, -180..180) that takes hue `from` to hue `to` the
 * short way round the colour wheel, so a fade from 172 to -52 turns 136
 * degrees instead of sweeping 224 back through every colour.
 */
export function shortestHueTurn(fromDeg: number, toDeg: number): number {
  const turn = (((toDeg - fromDeg) % 360) + 540) % 360 - 180;
  // -180 and 180 are the same turn; prefer the positive one
  return turn === -180 ? 180 : turn;
}
