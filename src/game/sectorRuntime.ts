/**
 * Sector Runtime - the thin caller around the sector director
 *
 * Reads what the director needs from the stores, steps it, and applies what
 * it answers: spawn invaders, award the clean bonus, move the HUD's sector
 * number and the banner. All the decisions are in sectorDirector.ts (pure of
 * stores, unit-tested); this is only the wiring.
 *
 * Called once per frame from EnemyManager's useFrame, only while playing. On
 * nearly every frame the director answers IDLE_STEP and nothing is written.
 */

import { GAME_CONFIG, getShipConfig } from '../config';
import { WIDEST_REGULAR_INVADER } from '../config/enemyConfigs';
import { useEnemyStore, createEnemy, spawnCorridorWidth } from '../stores/enemyStore';
import { useGameStore } from '../stores/gameStore';
import { usePlayerStore } from '../stores/playerStore';
import { useRunStore } from '../stores/runStore';
import { traceEnemy } from '../ai/trace';
import { gameClock } from './gameClock';
import { IDLE_STEP, sectorDirector, stepSectorDirector } from './sectorDirector';
import type { Corridor } from './sectorPlan';

// Refilled every frame rather than rebuilt, so the step allocates nothing
const corridor: Corridor = {
  boundsWidth: GAME_CONFIG.PLAYER_BOUNDS.maxX - GAME_CONFIG.PLAYER_BOUNDS.minX,
  shipWidth: 1,
  invaderWidth: WIDEST_REGULAR_INVADER,
};

/** One frame of sectors. Call once per frame, only while phase === 'playing'. */
export function tickSectors(): void {
  const game = useGameStore.getState();

  corridor.boundsWidth = spawnCorridorWidth();
  corridor.shipWidth = getShipConfig(usePlayerStore.getState().selectedShipId).hitbox.width;

  const step = stepSectorDirector(
    gameClock.elapsed * 1000,
    useEnemyStore.getState().enemies.length,
    game.escapes,
    corridor,
    Math.random
  );
  if (step === IDLE_STEP) return;

  const run = useRunStore.getState();

  if (step.bannerExpired) run.hideBanner();

  if (step.sectorStarted !== null) run.startSector(step.sectorStarted);

  if (step.sectorCleared) {
    const { sector, bonus, perfect } = step.sectorCleared;
    // A bonus award, not a kill: flat, not multiplied by the streak
    if (bonus > 0) game.addScore(bonus);
    run.clearSector(sector, bonus, perfect);
  }

  if (step.spawns.length > 0) {
    const addEnemy = useEnemyStore.getState().addEnemy;
    for (const spawn of step.spawns) {
      const enemy = createEnemy(spawn.id, spawn);
      addEnemy(enemy);
      traceEnemy('spawn', {
        id: enemy.id,
        x: Math.round(enemy.position.x * 100) / 100,
        y: Math.round(enemy.position.y * 100) / 100,
        type: enemy.invaderType,
        sector: sectorDirector.sector,
      });
    }
  }
}
