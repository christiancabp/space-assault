/**
 * Double-tap detection for the barrel roll - pure, so it can be unit tested.
 *
 * One tracker per direction; Player decides what counts as a fresh press
 * (keyboard or joystick flick) and reports it here.
 *
 * Times are game-clock ms, which do not move while paused. A tap from just
 * before a pause is therefore still "recent" on the first frame back, so the
 * owner must forgetTap() on resume or the next single tap would roll.
 */

export interface TapTracker {
  /**
   * Game-clock ms of the last fresh press. -Infinity = none: the clock starts
   * at 0 each run, so a 0 here would turn a single tap in the first 300ms
   * into a roll.
   */
  lastPressMs: number;
}

export function createTapTracker(): TapTracker {
  return { lastPressMs: -Infinity };
}

/**
 * Record a fresh press at `nowMs`. Returns true when it lands inside
 * `windowMs` of the press before it - the second tap of a double-tap.
 */
export function registerTap(tap: TapTracker, nowMs: number, windowMs: number): boolean {
  const isDoubleTap = nowMs - tap.lastPressMs < windowMs;
  tap.lastPressMs = nowMs;
  return isDoubleTap;
}

/** Drop any earlier tap (resume from pause, start of a run). */
export function forgetTap(tap: TapTracker): void {
  tap.lastPressMs = -Infinity;
}
