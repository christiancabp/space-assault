import { beforeEach, describe, expect, it } from 'vitest';
import { GAME_CONFIG } from '../config';
import {
  gameClock,
  advanceGameClock,
  holdGameClock,
  resetGameClock,
  stepGameClock,
} from './gameClock';
import type { GamePhase } from '../types/game.types';

const MAX = GAME_CONFIG.MAX_FRAME_DELTA;

describe('gameClock', () => {
  beforeEach(() => {
    resetGameClock();
  });

  it('starts a run at zero with timeScale 1', () => {
    expect(gameClock.elapsed).toBe(0);
    expect(gameClock.delta).toBe(0);
    expect(gameClock.timeScale).toBe(1);
  });

  it('accumulates elapsed and exposes the frame delta', () => {
    advanceGameClock(0.016);
    expect(gameClock.delta).toBeCloseTo(0.016);
    expect(gameClock.elapsed).toBeCloseTo(0.016);

    advanceGameClock(0.02);
    expect(gameClock.delta).toBeCloseTo(0.02);
    expect(gameClock.elapsed).toBeCloseTo(0.036);
  });

  it('clamps a stalled frame to MAX_FRAME_DELTA', () => {
    expect(MAX).toBe(0.1);

    advanceGameClock(5); // tab was hidden for five seconds
    expect(gameClock.delta).toBe(MAX);
    expect(gameClock.elapsed).toBe(MAX);

    advanceGameClock(0.2); // a 5 fps frame
    expect(gameClock.delta).toBe(MAX);
    expect(gameClock.elapsed).toBeCloseTo(MAX * 2);
  });

  it('never steps backwards on a negative or NaN delta', () => {
    advanceGameClock(0.05);
    advanceGameClock(-1);
    expect(gameClock.delta).toBe(0);
    expect(gameClock.elapsed).toBeCloseTo(0.05);

    advanceGameClock(Number.NaN);
    expect(gameClock.delta).toBe(0);
    expect(gameClock.elapsed).toBeCloseTo(0.05);
  });

  it('multiplies timeScale into the delta, after the clamp', () => {
    gameClock.timeScale = 0.5;
    advanceGameClock(0.02);
    expect(gameClock.delta).toBeCloseTo(0.01);
    expect(gameClock.elapsed).toBeCloseTo(0.01);

    advanceGameClock(1); // clamped to MAX first, then scaled
    expect(gameClock.delta).toBeCloseTo(MAX * 0.5);
    expect(gameClock.elapsed).toBeCloseTo(0.01 + MAX * 0.5);
  });

  it('steps only while playing: every other phase holds time at a zero delta', () => {
    expect(stepGameClock('playing', 0.016)).toBe(true);
    const before = gameClock.elapsed;
    expect(before).toBeCloseTo(0.016);

    const notPlaying: GamePhase[] = ['paused', 'menu', 'shipSelect', 'gameOver'];
    for (const phase of notPlaying) {
      // Frames keep arriving with real deltas; none of it counts
      expect(stepGameClock(phase, 0.016)).toBe(false);
      expect(stepGameClock(phase, 5)).toBe(false);
      expect(gameClock.elapsed).toBe(before);
      expect(gameClock.delta).toBe(0);
    }
  });

  it('carries on from where it was after a pause, with no catch-up step', () => {
    stepGameClock('playing', 0.016);
    stepGameClock('playing', 0.016);
    const before = gameClock.elapsed;

    for (let i = 0; i < 600; i++) stepGameClock('paused', 0.016); // ten seconds paused

    expect(stepGameClock('playing', 0.016)).toBe(true);
    expect(gameClock.delta).toBeCloseTo(0.016);
    expect(gameClock.elapsed).toBeCloseTo(before + 0.016);
  });

  it('holds elapsed and reads a zero delta on a paused frame', () => {
    advanceGameClock(0.016);
    const before = gameClock.elapsed;

    holdGameClock();
    holdGameClock();
    expect(gameClock.elapsed).toBe(before);
    expect(gameClock.delta).toBe(0);

    advanceGameClock(0.016); // resume: continues from where it was
    expect(gameClock.elapsed).toBeCloseTo(before + 0.016);
  });

  it('resets elapsed, delta and timeScale', () => {
    gameClock.timeScale = 0.25;
    advanceGameClock(0.05);

    resetGameClock();
    expect(gameClock.elapsed).toBe(0);
    expect(gameClock.delta).toBe(0);
    expect(gameClock.timeScale).toBe(1);
  });
});
