import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Browser-only side effects pulled in through resetRun / the runtime
vi.mock('../audio/soundManager', () => ({ playSfx: vi.fn() }));
vi.mock('../ai/trace', () => ({ traceEnemy: vi.fn() }));

import { resetRun } from './resetRun';
import { stepGameClock } from './gameClock';
import { sectorDirector } from './sectorDirector';
import { getSectorParams, type SpawnPlanEntry } from './sectorPlan';
import { tickSectors } from './sectorRuntime';
import { useGameStore } from '../stores/gameStore';
import { usePlayerStore } from '../stores/playerStore';
import { useEnemyStore, createEnemy, spawnCorridorWidth } from '../stores/enemyStore';
import { usePlayAreaStore, type PlayBounds } from '../stores/playAreaStore';
import { GAME_CONFIG, getShipConfig } from '../config';
import { WIDEST_REGULAR_INVADER } from '../config/enemyConfigs';
import type { Enemy } from '../types/game.types';

/**
 * The hand-off from the sector plan to the invaders on the board: the
 * director's tests stop at what a step returns, these follow it through
 * tickSectors() and createEnemy() into the enemy store, and check that the
 * live corridor and the chosen ship reach the planner.
 */

const { SECTORS, ENEMY_SPAWN_X_RANGE, ENEMY_SPAWN_Y_RANGE, ENEMY_SPAWN_Z } = GAME_CONFIG;

// A portrait phone: narrower than the spawn x range, and inside the y range
const NARROW: PlayBounds = { minX: -3.2, maxX: 3.2, minY: 2, maxY: 5 };
const DESIGNED: PlayBounds = { ...usePlayAreaStore.getState().bounds };
const DEFAULT_SHIP = usePlayerStore.getState().selectedShipId;

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One frame the way the game runs it: step the clock, then the sectors. */
function frame(seconds = 0.05): void {
  if (stepGameClock(useGameStore.getState().phase, seconds)) tickSectors();
}

/**
 * Play sector `n` until its whole plan is on the board, shooting every
 * invader the frame it appears (so the cap never holds anything back).
 * Returns the invaders in spawn order next to the plan they came from.
 * Call with the run fresh, or just after sector n-1 was played this way.
 */
function playSector(n: number): { released: Enemy[]; plan: SpawnPlanEntry[] } {
  const released: Enemy[] = [];
  for (let i = 0; i < 20000; i++) {
    frame();
    if (sectorDirector.sector !== n) continue; // Still the breather before it
    released.push(...useEnemyStore.getState().enemies);
    useEnemyStore.getState().clearEnemies();
    if (sectorDirector.nextIndex >= sectorDirector.plan.length) {
      return { released, plan: [...sectorDirector.plan] };
    }
  }
  throw new Error(`sector ${n} was never released`);
}

/** Widest stretch of [minX, maxX] that none of these invaders covers. */
function freeGap(xs: number[], minX: number, maxX: number): number {
  const half = WIDEST_REGULAR_INVADER / 2;
  let widest = 0;
  let freeFrom = minX;
  for (const x of [...xs].sort((a, b) => a - b)) {
    widest = Math.max(widest, x - half - freeFrom);
    freeFrom = Math.max(freeFrom, Math.min(maxX, x + half));
  }
  return Math.max(widest, maxX - freeFrom);
}

function startRun(bounds: PlayBounds, shipId = DEFAULT_SHIP): void {
  usePlayAreaStore.getState().setBounds(bounds);
  usePlayerStore.getState().setShipId(shipId);
  resetRun();
  useGameStore.getState().startGame();
}

beforeEach(() => {
  // The plan is made with Math.random in the game; seeded here so every run
  // of the suite sees the same sectors
  vi.spyOn(Math, 'random').mockImplementation(seeded(7));
});

afterEach(() => {
  vi.restoreAllMocks();
  usePlayAreaStore.getState().setBounds(DESIGNED);
  usePlayerStore.getState().setShipId(DEFAULT_SHIP);
  resetRun();
});

describe('createEnemy: a planned spawn becomes an invader', () => {
  const spawn = { invaderType: 'invader3', approachSpeed: 5.5, attackSpeed: 18 } as const;

  it('maps the fractions onto the live play bounds, edge to edge', () => {
    usePlayAreaStore.getState().setBounds(NARROW);

    const low = createEnemy('a', { ...spawn, xFrac: 0, yFrac: 0 });
    const high = createEnemy('b', { ...spawn, xFrac: 1, yFrac: 1 });
    const between = createEnemy('c', { ...spawn, xFrac: 0.25, yFrac: 0.5 });

    expect(low.position).toEqual({ x: NARROW.minX, y: NARROW.minY, z: ENEMY_SPAWN_Z });
    expect(high.position).toEqual({ x: NARROW.maxX, y: NARROW.maxY, z: ENEMY_SPAWN_Z });
    expect(between.position.x).toBeCloseTo(-1.6);
    expect(between.position.y).toBeCloseTo(3.5);
    expect(spawnCorridorWidth()).toBeCloseTo(6.4);
  });

  it('stays inside the spawn ranges when the play bounds are wider', () => {
    usePlayAreaStore.getState().setBounds({ minX: -50, maxX: 50, minY: -50, maxY: 50 });

    const low = createEnemy('a', { ...spawn, xFrac: 0, yFrac: 0 });
    const high = createEnemy('b', { ...spawn, xFrac: 1, yFrac: 1 });

    expect(low.position.x).toBe(ENEMY_SPAWN_X_RANGE.min);
    expect(low.position.y).toBe(ENEMY_SPAWN_Y_RANGE.min);
    expect(high.position.x).toBe(ENEMY_SPAWN_X_RANGE.max);
    expect(high.position.y).toBe(ENEMY_SPAWN_Y_RANGE.max);
    expect(spawnCorridorWidth()).toBe(ENEMY_SPAWN_X_RANGE.max - ENEMY_SPAWN_X_RANGE.min);
  });

  it('carries the planned type and speeds', () => {
    const enemy = createEnemy('enemy-9', { ...spawn, xFrac: 0.5, yFrac: 0.5 });

    expect(enemy.id).toBe('enemy-9');
    expect(enemy.invaderType).toBe('invader3');
    expect(enemy.approachSpeed).toBe(5.5);
    expect(enemy.attackSpeed).toBe(18);
    // Starts out approaching, at its own approach speed
    expect(enemy.phase).toBe('approaching');
    expect(enemy.velocity).toEqual({ x: 0, y: 0, z: 5.5 });
  });
});

describe('tickSectors: the plan reaches the board', () => {
  it('every invader is its plan entry - position, type and the sector speeds', () => {
    startRun(NARROW);
    const width = NARROW.maxX - NARROW.minX;
    const height = NARROW.maxY - NARROW.minY;
    let spawnedBefore = 0;
    let inFormation = 0;

    // Far enough for formations (from sector 3) and all three type mixes
    for (let n = 1; n <= 6; n++) {
      const { released, plan } = playSector(n);
      const params = getSectorParams(n);
      expect(released).toHaveLength(plan.length);
      expect(plan).toHaveLength(params.enemyCount);

      released.forEach((enemy, i) => {
        const planned = plan[i];
        expect(enemy.id).toBe(`enemy-${spawnedBefore + i}`);
        expect(enemy.position.x).toBeCloseTo(planned.xFrac * width + NARROW.minX, 10);
        expect(enemy.position.y).toBeCloseTo(planned.yFrac * height + NARROW.minY, 10);
        expect(enemy.position.z).toBe(ENEMY_SPAWN_Z);
        expect(enemy.invaderType).toBe(planned.invaderType);
        expect(enemy.approachSpeed).toBe(params.approachSpeed);
        expect(enemy.attackSpeed).toBe(params.attackSpeed);
        if (planned.groupSize > 1) inFormation++;
      });
      spawnedBefore += released.length;
    }

    // Not vacuous: formations did make it onto the board
    expect(inFormation).toBeGreaterThan(0);
  });

  it('sector 2 invaders are on the board at 4.24 / 15.6', () => {
    startRun(DESIGNED);
    const first = playSector(1).released;
    expect(first[0].approachSpeed).toBe(GAME_CONFIG.ENEMY_APPROACH_SPEED);
    expect(first[0].attackSpeed).toBe(GAME_CONFIG.ENEMY_ATTACK_SPEED);

    const second = playSector(2).released;
    expect(second).toHaveLength(SECTORS.baseEnemies + SECTORS.enemiesPerSector);
    for (const enemy of second) {
      expect(enemy.approachSpeed).toBeCloseTo(4.24);
      expect(enemy.attackSpeed).toBeCloseTo(15.6);
      expect(enemy.velocity.z).toBeCloseTo(4.24);
    }
  });
});

describe('tickSectors: the live corridor and the chosen ship reach the planner', () => {
  it('on a narrow corridor with a 3-wide ship, every group on the board leaves the ship room', () => {
    const shipId = 'time-machine';
    const shipWidth = getShipConfig(shipId).hitbox.width;
    expect(shipWidth).toBe(3);
    const needed = shipWidth + 2 * SECTORS.gapMargin;

    startRun(NARROW, shipId);
    let groupsChecked = 0;

    for (let n = 1; n <= 12; n++) {
      const { released, plan } = playSector(n);
      // Fitted to the phone's corridor, not the designed 20 units
      expect(sectorDirector.plannedWidth).toBeCloseTo(NARROW.maxX - NARROW.minX);

      for (let i = 0; i < plan.length; i += plan[i].groupSize) {
        const size = plan[i].groupSize;
        if (size < 2) continue;
        // World positions, as the ship meets them
        const xs = released.slice(i, i + size).map((enemy) => enemy.position.x);
        expect(freeGap(xs, NARROW.minX, NARROW.maxX)).toBeGreaterThanOrEqual(needed - 1e-9);
        groupsChecked++;
      }
    }

    // Not vacuous: some groups of two or more did fit and were measured
    expect(groupsChecked).toBeGreaterThan(0);
  });
});
