/**
 * Enemy Fire - which invader shoots, and when
 *
 * Invaders shoot back one slow bolt at a time: a single shooter is picked on a
 * steady cadence, glows for a moment (the telegraph), then one bolt leaves.
 * There are no bursts, one invader never fires twice inside its cooldown, and
 * only invaders still on their slow approach, far enough out, may be picked -
 * so every bolt has time to be seen and stepped out of.
 *
 * PATTERN: Module-level mutable state on the game clock (like sectorDirector)
 * plus a step function that touches no store: it is told what is on the board
 * and answers what should happen. enemyFireRuntime.ts does the store writes.
 */

import { GAME_CONFIG } from '../config';
import type { EnemyPhase } from '../types/game.types';

const FIRE = GAME_CONFIG.ENEMY_FIRE;

/** The part of an invader the fire control looks at (store enemies fit as-is). */
export interface FireCandidate {
  id: string;
  phase: EnemyPhase;
  position: { z: number };
}

/** What one frame of fire control decided. */
export interface FireStep {
  /** This invader starts winding up (show the glow) */
  telegraph: string | null;
  /** This invader's bolt leaves now */
  fire: string | null;
  /** This invader's wind-up was called off (hide the glow) */
  cancelled: string | null;
}

/** Shared answer for the frames where nothing happens (compare by identity). */
export const IDLE_FIRE: FireStep = Object.freeze({ telegraph: null, fire: null, cancelled: null });

export const enemyFire = {
  /** Game time (ms) from which the next shooter may be picked */
  nextPickAtMs: FIRE.firstShotDelayMs as number,
  /** The invader winding up, and when its bolt leaves */
  pending: null as { id: string; fireAtMs: number } | null,
  /** When each invader last fired (game ms), for the per-invader cooldown */
  lastShotAtMs: new Map<string, number>(),
};

/** Back to the quiet start of a run. */
export function resetEnemyFire(): void {
  enemyFire.nextPickAtMs = FIRE.firstShotDelayMs;
  enemyFire.pending = null;
  enemyFire.lastShotAtMs.clear();
}

/** Time between shots in sector n: shorter each sector, down to a floor. */
export function fireIntervalMs(sector: number): number {
  const n = Math.max(1, Math.floor(sector));
  return Math.max(FIRE.minIntervalMs, FIRE.intervalMs * Math.pow(FIRE.intervalDecay, n - 1));
}

function canFire(invader: FireCandidate, nowMs: number): boolean {
  if (invader.phase !== 'approaching') return false;
  const z = invader.position.z;
  if (z < FIRE.minZ || z > FIRE.maxZ) return false;
  const last = enemyFire.lastShotAtMs.get(invader.id);
  return last === undefined || nowMs - last >= FIRE.invaderCooldownMs;
}

/** Drop cooldown entries for invaders that no longer exist. */
function forgetGone(invaders: readonly FireCandidate[]): void {
  if (enemyFire.lastShotAtMs.size <= 48) return;
  const alive = new Set<string>();
  for (const invader of invaders) alive.add(invader.id);
  for (const id of enemyFire.lastShotAtMs.keys()) {
    if (!alive.has(id)) enemyFire.lastShotAtMs.delete(id);
  }
}

/**
 * One frame of fire control.
 *
 * @param nowMs       game time
 * @param sector      current sector (sets the cadence)
 * @param invaders    everything alive on the board
 * @param activeBolts enemy bolts already in flight
 * @param holdFire    true while invaders must not shoot (AI pilot engaged)
 * @param rng         0..1, picks among the eligible invaders
 */
export function stepEnemyFire(
  nowMs: number,
  sector: number,
  invaders: readonly FireCandidate[],
  activeBolts: number,
  holdFire: boolean,
  rng: () => number
): FireStep {
  const pending = enemyFire.pending;

  if (pending) {
    let shooter: FireCandidate | undefined;
    for (const invader of invaders) {
      if (invader.id === pending.id) {
        shooter = invader;
        break;
      }
    }

    // Shot down mid wind-up, started its dive, or told to hold: no bolt. The
    // next pick waits a full interval, so killing a glowing invader buys time.
    if (!shooter || shooter.phase !== 'approaching' || holdFire) {
      enemyFire.pending = null;
      enemyFire.nextPickAtMs = nowMs + fireIntervalMs(sector);
      return shooter ? { telegraph: null, fire: null, cancelled: shooter.id } : IDLE_FIRE;
    }

    if (nowMs < pending.fireAtMs) return IDLE_FIRE;

    enemyFire.pending = null;
    enemyFire.lastShotAtMs.set(shooter.id, nowMs);
    enemyFire.nextPickAtMs = nowMs + fireIntervalMs(sector);
    forgetGone(invaders);
    return { telegraph: null, fire: shooter.id, cancelled: null };
  }

  if (holdFire || nowMs < enemyFire.nextPickAtMs || activeBolts >= FIRE.maxActive) {
    return IDLE_FIRE;
  }

  // Count the eligible invaders, then walk to the chosen one: no array is
  // built on the frames where a pick is due but nobody can fire.
  let eligible = 0;
  for (const invader of invaders) if (canFire(invader, nowMs)) eligible++;
  if (eligible === 0) return IDLE_FIRE;

  let pick = Math.min(eligible - 1, Math.floor(rng() * eligible));
  for (const invader of invaders) {
    if (!canFire(invader, nowMs)) continue;
    if (pick-- === 0) {
      enemyFire.pending = { id: invader.id, fireAtMs: nowMs + FIRE.telegraphMs };
      return { telegraph: invader.id, fire: null, cancelled: null };
    }
  }
  return IDLE_FIRE;
}
