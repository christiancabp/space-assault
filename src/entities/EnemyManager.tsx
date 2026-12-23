/**
 * EnemyManager - Spawns and renders enemies
 *
 * Handles:
 * - Running the sector director each frame (it decides what spawns and when)
 * - Rendering all active enemies
 *
 * PATTERN: Manager with spawning logic
 * - useFrame drives the sectors (game clock, via sectorRuntime)
 * - Subscribes to enemy array for rendering
 */

import { useFrame } from '@react-three/fiber';
import { useEnemyStore } from '../stores/enemyStore';
import { useGameStore } from '../stores/gameStore';
import { Enemy } from './Enemy';
import { tickSectors } from '../game/sectorRuntime';
import { tickEnemyFire } from '../game/enemyFireRuntime';

export function EnemyManager() {
  // Store state
  const enemies = useEnemyStore((state) => state.enemies);

  // Sector logic runs every frame
  useFrame(() => {
    // Only during active gameplay (stays mounted while paused)
    if (useGameStore.getState().phase !== 'playing') return;

    // The schedule, the sector number and the invader ids live in
    // sectorDirector (module-level, on the game clock), so a pause neither
    // restarts them nor bursts a spawn. This is the only spawner.
    tickSectors();

    // Then the invaders' own fire: who winds up, whose bolt leaves
    tickEnemyFire();
  });

  return (
    <>
      {enemies.map((enemy) => (
        <Enemy key={enemy.id} enemy={enemy} />
      ))}
    </>
  );
}
