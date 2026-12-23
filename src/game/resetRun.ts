/**
 * resetRun - wipe everything that belongs to one run
 *
 * The single place that knows what "a clean slate" means. Call it before
 * startGame() (start, play again) or resetGame() (quit to menu); those two
 * reset the game store's own score / lives / kills / escapes and the streak
 * (streak, multiplier, bestStreak, streakBreaks).
 *
 * Anything new that lives for the length of a run - a store slice or a
 * module-level timer/counter - gets its reset added here, not in the screens.
 *
 * Not reset here on purpose: the chosen ship and audio settings (persisted
 * preferences), and the AI pilot's stats (AiPilotController clears those
 * when a new run starts).
 */

import { useEnemyStore } from '../stores/enemyStore';
import { useBulletStore } from '../stores/bulletStore';
import { useEffectsStore } from '../stores/effectsStore';
import { usePlayerStore } from '../stores/playerStore';
import { resetCollisionState } from '../systems/collisionSystem';
import { useRunStore } from '../stores/runStore';
import { resetGameClock } from './gameClock';
import { resetSectorDirector } from './sectorDirector';
import { resetEnemyFire } from './enemyFire';

export function resetRun(): void {
  // Entities and effects
  useEnemyStore.getState().clearEnemies();
  useBulletStore.getState().clearBullets();
  useEffectsStore.getState().clearEffects();

  // Player position + combat flags (invulnerable, barrel rolling)
  usePlayerStore.getState().resetPlayer();

  // Sector number + banner the UI shows (back to sector 1, nothing showing)
  useRunStore.getState().resetRunState();

  // Module-level run state: game time, the sector director (current sector,
  // its schedule, breather, invader ids), invulnerability expiry and the
  // swept test's last-seen positions
  resetGameClock();
  resetSectorDirector();
  resetEnemyFire();
  resetCollisionState();
}
