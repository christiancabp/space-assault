/**
 * Enemy Fire Runtime - the thin caller around the fire control
 *
 * Reads the board from the stores, steps enemyFire.ts, and applies its answer:
 * light or clear a shooter's wind-up glow, launch its bolt. All the decisions
 * are in enemyFire.ts (no stores, unit-tested); this is only the wiring.
 *
 * Called once per frame from EnemyManager's useFrame, only while playing. On
 * nearly every frame the fire control answers IDLE_FIRE and nothing is written.
 */

import { GAME_CONFIG } from '../config';
import { useEnemyStore } from '../stores/enemyStore';
import { useBulletStore, createEnemyBolt } from '../stores/bulletStore';
import { useAiPilotStore } from '../stores/aiPilotStore';
import { playSfx } from '../audio/soundManager';
import { gameClock } from './gameClock';
import { IDLE_FIRE, stepEnemyFire } from './enemyFire';
import { sectorDirector } from './sectorDirector';

/** One frame of enemy fire. Call once per frame, only while phase === 'playing'. */
export function tickEnemyFire(): void {
  const enemyStore = useEnemyStore.getState();
  const bulletStore = useBulletStore.getState();

  let activeBolts = 0;
  for (const bullet of bulletStore.bullets) {
    if (bullet.ownerId !== 'player') activeBolts++;
  }

  const step = stepEnemyFire(
    gameClock.elapsed * 1000,
    sectorDirector.sector,
    enemyStore.enemies,
    activeBolts,
    // The AI pilot's grid and prompt know nothing about bolts, so invaders
    // hold fire while it flies; otherwise it would be shot blind.
    useAiPilotStore.getState().enabled,
    Math.random
  );
  if (step === IDLE_FIRE) return;

  if (step.telegraph !== null) enemyStore.updateEnemy(step.telegraph, { charging: true });
  if (step.cancelled !== null) enemyStore.updateEnemy(step.cancelled, { charging: false });

  if (step.fire !== null) {
    const shooter = enemyStore.enemies.find((enemy) => enemy.id === step.fire);
    if (!shooter) return;
    enemyStore.updateEnemy(shooter.id, { charging: false });
    bulletStore.addBullet(createEnemyBolt(shooter));
    playSfx('laser', GAME_CONFIG.ENEMY_FIRE.sfxRate);
  }
}
