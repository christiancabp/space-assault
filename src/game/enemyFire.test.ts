import { beforeEach, describe, expect, it } from 'vitest';
import { GAME_CONFIG } from '../config';
import {
  IDLE_FIRE,
  enemyFire,
  fireIntervalMs,
  resetEnemyFire,
  stepEnemyFire,
  type FireCandidate,
} from './enemyFire';

const F = GAME_CONFIG.ENEMY_FIRE;

const invader = (id: string, z: number, phase: FireCandidate['phase'] = 'approaching'): FireCandidate => ({
  id,
  phase,
  position: { z },
});

/** Always pick the first eligible invader. */
const first = () => 0;

/** Step with sensible defaults: sector 1, no bolts in flight, not holding fire. */
const step = (
  nowMs: number,
  invaders: FireCandidate[],
  opts: { sector?: number; bolts?: number; hold?: boolean; rng?: () => number } = {}
) => stepEnemyFire(nowMs, opts.sector ?? 1, invaders, opts.bolts ?? 0, opts.hold ?? false, opts.rng ?? first);

beforeEach(() => {
  resetEnemyFire();
});

describe('fireIntervalMs', () => {
  it('is the base interval in sector 1 and shrinks per sector down to the floor', () => {
    expect(fireIntervalMs(1)).toBe(F.intervalMs);
    expect(fireIntervalMs(2)).toBeCloseTo(F.intervalMs * F.intervalDecay);
    for (let n = 1; n < 40; n++) {
      expect(fireIntervalMs(n + 1)).toBeLessThanOrEqual(fireIntervalMs(n));
      expect(fireIntervalMs(n)).toBeGreaterThanOrEqual(F.minIntervalMs);
    }
    expect(fireIntervalMs(40)).toBe(F.minIntervalMs);
  });
});

describe('stepEnemyFire', () => {
  it('stays quiet for the first seconds of a run', () => {
    const invaders = [invader('enemy-0', -30)];
    expect(step(0, invaders)).toBe(IDLE_FIRE);
    expect(step(F.firstShotDelayMs - 1, invaders)).toBe(IDLE_FIRE);
  });

  it('telegraphs first, then fires one bolt after the wind-up', () => {
    const invaders = [invader('enemy-0', -30)];
    const t0 = F.firstShotDelayMs;

    const windUp = step(t0, invaders);
    expect(windUp.telegraph).toBe('enemy-0');
    expect(windUp.fire).toBeNull();

    // still winding up: nothing new happens
    expect(step(t0 + F.telegraphMs - 1, invaders)).toBe(IDLE_FIRE);

    const shot = step(t0 + F.telegraphMs, invaders);
    expect(shot.fire).toBe('enemy-0');
    expect(shot.telegraph).toBeNull();
  });

  it('never fires a burst: the next shot waits a full interval', () => {
    const invaders = [invader('enemy-0', -30), invader('enemy-1', -30)];
    const t0 = F.firstShotDelayMs;
    step(t0, invaders);
    const firedAt = t0 + F.telegraphMs;
    expect(step(firedAt, invaders).fire).toBe('enemy-0');

    expect(step(firedAt + 1, invaders)).toBe(IDLE_FIRE);
    expect(step(firedAt + F.intervalMs - 1, invaders)).toBe(IDLE_FIRE);
    expect(step(firedAt + F.intervalMs, invaders).telegraph).not.toBeNull();
  });

  it('does not let one invader fire twice inside its cooldown', () => {
    const invaders = [invader('enemy-0', -30)];
    const t0 = F.firstShotDelayMs;
    step(t0, invaders);
    const firedAt = t0 + F.telegraphMs;
    step(firedAt, invaders);

    // the interval has passed, but it is the only invader and it is cooling down
    const afterInterval = firedAt + F.intervalMs;
    expect(afterInterval - firedAt).toBeLessThan(F.invaderCooldownMs);
    expect(step(afterInterval, invaders)).toBe(IDLE_FIRE);

    // another invader may be picked meanwhile
    const both = [...invaders, invader('enemy-1', -30)];
    expect(step(afterInterval + 1, both).telegraph).toBe('enemy-1');
  });

  it('lets a cooled-down invader fire again', () => {
    const invaders = [invader('enemy-0', -39)];
    const t0 = F.firstShotDelayMs;
    step(t0, invaders);
    const firedAt = t0 + F.telegraphMs;
    step(firedAt, invaders);
    expect(step(firedAt + F.invaderCooldownMs, invaders).telegraph).toBe('enemy-0');
  });

  it('only picks invaders on their approach inside the firing window', () => {
    const t0 = F.firstShotDelayMs;
    expect(step(t0, [invader('diving', -30, 'attacking')])).toBe(IDLE_FIRE);
    expect(step(t0, [invader('too-close', F.maxZ + 0.1)])).toBe(IDLE_FIRE);
    expect(step(t0, [invader('too-far', F.minZ - 0.1)])).toBe(IDLE_FIRE);
    expect(step(t0, [])).toBe(IDLE_FIRE);
    expect(step(t0, [invader('ok', F.maxZ)]).telegraph).toBe('ok');
  });

  it('picks among the eligible invaders with the injected rng', () => {
    const invaders = [invader('a', -30), invader('diving', -30, 'attacking'), invader('b', -25), invader('c', -20)];
    const t0 = F.firstShotDelayMs;
    expect(step(t0, invaders, { rng: () => 0 }).telegraph).toBe('a');
    resetEnemyFire();
    expect(step(t0, invaders, { rng: () => 0.5 }).telegraph).toBe('b');
    resetEnemyFire();
    expect(step(t0, invaders, { rng: () => 0.999 }).telegraph).toBe('c');
  });

  it('waits while the sky already holds the maximum number of bolts', () => {
    const invaders = [invader('enemy-0', -30)];
    const t0 = F.firstShotDelayMs;
    expect(step(t0, invaders, { bolts: F.maxActive })).toBe(IDLE_FIRE);
    expect(step(t0 + 1, invaders, { bolts: F.maxActive - 1 }).telegraph).toBe('enemy-0');
  });

  it('cancels the shot when the shooter is destroyed during its wind-up', () => {
    const t0 = F.firstShotDelayMs;
    step(t0, [invader('enemy-0', -30), invader('enemy-1', -30)]);

    // enemy-0 is shot down before the bolt leaves
    const afterKill = step(t0 + 100, [invader('enemy-1', -30)]);
    expect(afterKill.fire).toBeNull();
    expect(afterKill.telegraph).toBeNull();

    // and the survivor does not fire at once to make up for it
    expect(step(t0 + F.telegraphMs, [invader('enemy-1', -30)])).toBe(IDLE_FIRE);
    expect(step(t0 + 100 + fireIntervalMs(1), [invader('enemy-1', -30)]).telegraph).toBe('enemy-1');
  });

  it('cancels the wind-up, and says so, if the shooter starts its dive', () => {
    const t0 = F.firstShotDelayMs;
    step(t0, [invader('enemy-0', -19)]);
    const cancelled = step(t0 + 100, [invader('enemy-0', -11, 'attacking')]);
    expect(cancelled.cancelled).toBe('enemy-0');
    expect(cancelled.fire).toBeNull();
  });

  it('holds fire while asked to, cancelling a wind-up in progress', () => {
    const invaders = [invader('enemy-0', -30)];
    const t0 = F.firstShotDelayMs;
    expect(step(t0, invaders, { hold: true })).toBe(IDLE_FIRE);

    step(t0 + 10, invaders); // wind-up begins
    const held = step(t0 + 100, invaders, { hold: true });
    expect(held.cancelled).toBe('enemy-0');
    expect(held.fire).toBeNull();

    // no bolt the instant the hold ends: a fresh wind-up comes first
    const resumed = step(t0 + 5000, invaders);
    expect(resumed.fire).toBeNull();
  });

  it('fires faster in later sectors', () => {
    const invaders = [invader('enemy-0', -30), invader('enemy-1', -30)];
    const t0 = F.firstShotDelayMs;
    step(t0, invaders, { sector: 6 });
    const firedAt = t0 + F.telegraphMs;
    step(firedAt, invaders, { sector: 6 });
    const next = firedAt + fireIntervalMs(6);
    expect(fireIntervalMs(6)).toBeLessThan(F.intervalMs);
    expect(step(next - 1, invaders, { sector: 6 })).toBe(IDLE_FIRE);
    expect(step(next, invaders, { sector: 6 }).telegraph).not.toBeNull();
  });

  it('forgets invaders that are gone, so the cooldown table stays small', () => {
    let now = F.firstShotDelayMs;
    for (let i = 0; i < 200; i++) {
      const only = [invader(`enemy-${i}`, -30)];
      step(now, only);
      now += F.telegraphMs;
      step(now, only);
      now += F.intervalMs;
    }
    expect(enemyFire.lastShotAtMs.size).toBeLessThanOrEqual(64);
  });

  it('reset returns to the quiet start of a run', () => {
    const invaders = [invader('enemy-0', -30)];
    step(F.firstShotDelayMs, invaders);
    resetEnemyFire();
    expect(enemyFire.pending).toBeNull();
    expect(enemyFire.lastShotAtMs.size).toBe(0);
    expect(step(0, invaders)).toBe(IDLE_FIRE);
    expect(step(F.firstShotDelayMs, invaders).telegraph).toBe('enemy-0');
  });
});

describe('bolt clean-up', () => {
  it('removes a missed bolt behind every ship, well before it reaches the camera', async () => {
    const { SHIP_CONFIGS } = await import('../config/shipConfigs');
    const deepestShip = Math.max(...Object.values(SHIP_CONFIGS).map((ship) => ship.hitbox.depth));
    // still alive for as long as it could touch any ship
    const lastContactZ = GAME_CONFIG.PLAYER_Z + (deepestShip + F.boltSize.z) / 2;
    expect(F.despawnZ).toBeGreaterThan(lastContactZ);
    // gone before the tail could fill the view
    expect(F.despawnZ).toBeLessThan(GAME_CONFIG.CAMERA.position.z - 4);
    expect(F.despawnZ).toBeLessThan(GAME_CONFIG.DESPAWN_Z);
  });
});
