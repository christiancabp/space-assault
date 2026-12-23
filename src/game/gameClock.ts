/**
 * Game Clock - the one source of gameplay time
 *
 * PATTERN: Module-level mutable object read in useFrame (same zero-re-render
 * approach as touchInput). GameLoop advances it once per frame, before any
 * entity runs; everything that affects gameplay reads it instead of the R3F
 * clock or wall-clock timers, so pausing freezes all of it together and a
 * new run starts from zero.
 *
 * Purely visual animation (stars, flames, camera, explosions) stays on the
 * R3F clock on purpose - it should keep moving behind the pause screen.
 */

import { GAME_CONFIG } from '../config';
import type { GamePhase } from '../types/game.types';

export const gameClock = {
  /** Seconds of unpaused play in the current run */
  elapsed: 0,
  /** Scaled seconds for the current frame (0 on a frame with no gameplay) */
  delta: 0,
  /** Reserved for slow motion; stays 1 for now */
  timeScale: 1,
};

/**
 * Step the clock by one frame. Call exactly once per frame, only while playing.
 * The raw delta is clamped first so a stalled tab can't produce a giant step
 * (and with it, tunnelling or a burst of spawns).
 */
export function advanceGameClock(rawDelta: number): void {
  // `> 0` also rejects NaN
  const clamped = rawDelta > 0 ? Math.min(rawDelta, GAME_CONFIG.MAX_FRAME_DELTA) : 0;
  gameClock.delta = clamped * gameClock.timeScale;
  gameClock.elapsed += gameClock.delta;
}

/** A frame with no gameplay (paused): time holds, and the delta reads zero. */
export function holdGameClock(): void {
  gameClock.delta = 0;
}

/**
 * One frame of the clock, gated on the phase: time moves only while playing
 * and holds in every other phase. Returns whether gameplay runs this frame.
 * GameLoop calls this once per frame; nothing else moves the clock.
 */
export function stepGameClock(phase: GamePhase, rawDelta: number): boolean {
  if (phase !== 'playing') {
    holdGameClock();
    return false;
  }
  advanceGameClock(rawDelta);
  return true;
}

/** Back to zero for a new run. */
export function resetGameClock(): void {
  gameClock.elapsed = 0;
  gameClock.delta = 0;
  gameClock.timeScale = 1;
}
