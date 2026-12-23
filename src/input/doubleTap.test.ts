import { describe, expect, it } from 'vitest';
import { createTapTracker, forgetTap, registerTap } from './doubleTap';
import { GAME_CONFIG } from '../config';

const WINDOW = GAME_CONFIG.BARREL_ROLL.doubleTapThreshold; // 300 ms

describe('double-tap tracker', () => {
  it('a single tap is not a double-tap, even in the first moments of a run', () => {
    // Game time starts at 0, so "no earlier tap" must not look like a tap at 0
    const tap = createTapTracker();
    expect(registerTap(tap, 16, WINDOW)).toBe(false);
  });

  it('two taps inside the window are a double-tap', () => {
    const tap = createTapTracker();
    expect(registerTap(tap, 1000, WINDOW)).toBe(false);
    expect(registerTap(tap, 1000 + WINDOW - 1, WINDOW)).toBe(true);
  });

  it('two taps a full window apart are not', () => {
    const tap = createTapTracker();
    expect(registerTap(tap, 1000, WINDOW)).toBe(false);
    expect(registerTap(tap, 1000 + WINDOW, WINDOW)).toBe(false);
    // ...but the late tap starts a new window of its own
    expect(registerTap(tap, 1000 + WINDOW + 100, WINDOW)).toBe(true);
  });

  it('each direction keeps its own window', () => {
    const left = createTapTracker();
    const right = createTapTracker();
    expect(registerTap(left, 1000, WINDOW)).toBe(false);
    expect(registerTap(right, 1100, WINDOW)).toBe(false);
    expect(registerTap(left, 1200, WINDOW)).toBe(true);
  });

  it('a tap before a pause does not pair with the first tap after resume', () => {
    const tap = createTapTracker();
    expect(registerTap(tap, 5000, WINDOW)).toBe(false);

    // Paused: game time stays at ~5000 however long the pause lasts. Without
    // the forget, the next tap is "16 ms later" and rolls.
    forgetTap(tap);

    expect(registerTap(tap, 5016, WINDOW)).toBe(false);
    // A real double-tap after resume still works
    expect(registerTap(tap, 5116, WINDOW)).toBe(true);
  });
});
