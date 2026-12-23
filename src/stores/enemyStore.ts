/**
 * Enemy Store - Manages all enemy entities
 *
 * PATTERN: Entity array with CRUD operations
 * - Enemies are stored as an array
 * - Each enemy has a unique ID for targeting
 * - Manager component reads array and renders Enemy components
 * - Individual Enemy components update their own position via updateEnemy
 *
 * NOTE: Position updates happen frequently (every frame), so we use
 * getState() in useFrame rather than subscribing to avoid re-renders.
 */

import { create } from 'zustand';
import type { Enemy, Vector3, EnemyPhase } from '../types/game.types';
import { GAME_CONFIG } from '../config';
import type { InvaderType } from '../config/enemyConfigs';
import { pickInvaderType } from '../game/sectorPlan';
import { usePlayAreaStore } from './playAreaStore';

interface EnemyState {
  enemies: Enemy[];

  // Actions
  addEnemy: (enemy: Enemy) => void;
  removeEnemy: (id: string) => void;
  updateEnemy: (id: string, updates: Partial<Enemy>) => void;
  updateEnemyPosition: (id: string, position: Vector3) => void;
  clearEnemies: () => void;
}

export const useEnemyStore = create<EnemyState>((set) => ({
  enemies: [],

  // Add a new enemy to the game
  addEnemy: (enemy) => {
    set((state) => ({
      enemies: [...state.enemies, enemy],
    }));
  },

  // Remove enemy by ID (when destroyed or exits screen)
  removeEnemy: (id) => {
    set((state) => ({
      enemies: state.enemies.filter((e) => e.id !== id),
    }));
  },

  // Update any enemy properties (phase, health, etc.)
  updateEnemy: (id, updates) => {
    set((state) => ({
      enemies: state.enemies.map((e) =>
        e.id === id ? { ...e, ...updates } : e
      ),
    }));
  },

  // Optimized position-only update (called every frame)
  updateEnemyPosition: (id, position) => {
    set((state) => ({
      enemies: state.enemies.map((e) =>
        e.id === id ? { ...e, position } : e
      ),
    }));
  },

  // Clear all enemies (on game reset)
  clearEnemies: () => {
    set({ enemies: [] });
  },
}));

/**
 * What the sector director decides for one invader. Positions are fractions
 * (0..1) of the spawn ranges so a plan made up front still lands inside
 * whatever the play bounds are when the invader appears.
 */
export interface EnemySpawn {
  xFrac: number;
  yFrac: number;
  invaderType: InvaderType;
  approachSpeed: number;
  attackSpeed: number;
}

/**
 * Width of the corridor invaders spawn across: the spawn x range clamped to
 * the live play bounds (same clamp as createEnemy).
 */
export function spawnCorridorWidth(): number {
  const { ENEMY_SPAWN_X_RANGE } = GAME_CONFIG;
  const bounds = usePlayAreaStore.getState().bounds;
  const xMin = Math.max(ENEMY_SPAWN_X_RANGE.min, bounds.minX);
  const xMax = Math.min(ENEMY_SPAWN_X_RANGE.max, bounds.maxX);
  return Math.max(0, xMax - xMin);
}

/**
 * Helper function to create a new enemy entity
 * Called for each spawn the sector director releases (game/sectorRuntime.ts).
 * Anything the spawn leaves out falls back to the sector-1 game: a random
 * spot, the sector-1 invader mix (weights in GAME_CONFIG.SECTORS.mix, picked
 * by sectorPlan's pickInvaderType) and the base speeds.
 */
export function createEnemy(id: string, spawn: Partial<EnemySpawn> = {}): Enemy {
  const {
    ENEMY_SPAWN_Z,
    ENEMY_SPAWN_X_RANGE,
    ENEMY_SPAWN_Y_RANGE,
    ENEMY_APPROACH_SPEED,
    ENEMY_ATTACK_SPEED,
  } = GAME_CONFIG;
  const {
    xFrac = Math.random(),
    yFrac = Math.random(),
    invaderType = pickInvaderType(1, Math.random),
    approachSpeed = ENEMY_APPROACH_SPEED,
    attackSpeed = ENEMY_ATTACK_SPEED,
  } = spawn;

  // Clamp spawn ranges to the live play bounds so enemies always arrive
  // inside the visible corridor (narrower on portrait phones)
  const bounds = usePlayAreaStore.getState().bounds;
  const xMin = Math.max(ENEMY_SPAWN_X_RANGE.min, bounds.minX);
  const xMax = Math.min(ENEMY_SPAWN_X_RANGE.max, bounds.maxX);
  const yMin = Math.max(ENEMY_SPAWN_Y_RANGE.min, bounds.minY);
  const yMax = Math.min(ENEMY_SPAWN_Y_RANGE.max, bounds.maxY);

  return {
    id,
    position: {
      x: xFrac * (xMax - xMin) + xMin,
      y: yFrac * (yMax - yMin) + yMin,
      z: ENEMY_SPAWN_Z,
    },
    velocity: {
      x: 0,
      y: 0,
      z: approachSpeed, // Moving toward player (positive Z)
    },
    health: 1,
    phase: 'approaching' as EnemyPhase,
    invaderType,
    approachSpeed,
    attackSpeed,
  };
}
