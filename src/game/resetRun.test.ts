import { describe, expect, it, vi } from 'vitest';
import { enemyFire } from './enemyFire';
import { GAME_CONFIG as FIRE_CONFIG } from '../config';

// Browser-only side effects pulled in through the collision system
vi.mock('../audio/soundManager', () => ({ playSfx: vi.fn() }));
vi.mock('../ai/trace', () => ({ traceEnemy: vi.fn() }));

import { resetRun } from './resetRun';
import { advanceGameClock, gameClock, stepGameClock } from './gameClock';
import { sectorDirector } from './sectorDirector';
import { tickSectors } from './sectorRuntime';
import { checkCollisions, collisionState } from '../systems/collisionSystem';
import { useGameStore } from '../stores/gameStore';
import { usePlayerStore } from '../stores/playerStore';
import { useEnemyStore, createEnemy } from '../stores/enemyStore';
import { useBulletStore, createPlayerBullet } from '../stores/bulletStore';
import { useEffectsStore } from '../stores/effectsStore';
import { useRunStore } from '../stores/runStore';
import { usePlayAreaStore } from '../stores/playAreaStore';
import { GAME_CONFIG } from '../config';

const { SECTORS } = GAME_CONFIG;

/**
 * One frame of the spawner, the way the game runs it: GameLoop steps the
 * clock by the phase, EnemyManager runs the sectors only while playing.
 */
function frame(seconds = 0.016): void {
  if (stepGameClock(useGameStore.getState().phase, seconds)) tickSectors();
}

/**
 * Shoot down whatever is on the board, frame after frame, until the director
 * announces the current sector cleared. Leaves the run in the breather.
 */
function clearCurrentSector(): void {
  const sector = sectorDirector.sector;
  for (let i = 0; i < 5000; i++) {
    frame(0.1);
    useEnemyStore.getState().clearEnemies();
    const banner = useRunStore.getState().banner;
    if (banner.kind === 'clear' && banner.sector === sector) return;
  }
  throw new Error(`sector ${sector} never cleared`);
}

/** Leave every kind of per-run state dirty, the way a real run would. */
function playABit(): void {
  useGameStore.getState().startGame();

  // Sector 1 start to finish, a breather, then a little of sector 2: the
  // director is mid-sector with its banner up and invaders on the board
  frame(0.1);
  clearCurrentSector();
  for (let i = 0; i < 45; i++) frame(0.1);

  const ship = usePlayerStore.getState().position;
  usePlayerStore.getState().setPosition({ x: 7, y: 4 });
  usePlayerStore.getState().setBarrelRolling(true);
  useBulletStore.getState().addBullet(createPlayerBullet(ship));
  useEffectsStore.getState().spawnExplosion(ship, '#fff');
  useEffectsStore.getState().spawnFloater(ship, '+100');
  useEffectsStore.getState().addTrauma(0.5);
  // A leak, then a streak long enough to be past x1 when the run is abandoned
  useGameStore.getState().enemyEscaped();
  for (let i = 0; i < 5; i++) useGameStore.getState().registerKill(i === 4);

  // Take a hit so the invulnerability timer is running
  usePlayerStore.getState().setBarrelRolling(false);
  const hitAt = usePlayerStore.getState().position;
  useEnemyStore.getState().addEnemy({
    ...createEnemy('enemy-rammer'),
    position: { ...hitAt },
  });
  checkCollisions();
  usePlayerStore.getState().setBarrelRolling(true);
}

function expectCleanRunState(): void {
  expect(useEnemyStore.getState().enemies).toEqual([]);
  expect(useBulletStore.getState().bullets).toEqual([]);
  expect(useEffectsStore.getState().explosions).toEqual([]);
  expect(useEffectsStore.getState().floaters).toEqual([]);
  expect(useEffectsStore.getState().trauma).toBe(0);

  const player = usePlayerStore.getState();
  expect(player.position).toEqual({ x: 0, y: 1, z: GAME_CONFIG.PLAYER_Z });
  expect(player.isInvulnerable).toBe(false);
  expect(player.isBarrelRolling).toBe(false);

  expect(gameClock.elapsed).toBe(0);
  expect(gameClock.delta).toBe(0);
  expect(gameClock.timeScale).toBe(1);

  // Sector director: before sector 1, nothing planned, ids back to enemy-0
  expect(sectorDirector.sector).toBe(0);
  expect(sectorDirector.plan).toEqual([]);
  expect(sectorDirector.nextIndex).toBe(0);
  expect(sectorDirector.spawned).toBe(0);
  expect(sectorDirector.offsetMs).toBe(0);
  expect(sectorDirector.waitingForRoom).toBe(false);
  expect(sectorDirector.breatherEndMs).toBeNull();
  expect(sectorDirector.bannerEndMs).toBeNull();
  expect(sectorDirector.escapesAtSectorStart).toBe(0);

  // What the UI shows: sector 1, no banner
  expect(useRunStore.getState().sector).toBe(1);
  expect(useRunStore.getState().banner).toEqual({ kind: 'none' });

  // Collision system: no invulnerability expiry, no last-seen positions
  expect(collisionState.invulnerableUntil).toBe(0);
  expect(collisionState.lastSeenZ.size).toBe(0);
}

/** The game store's side of a clean slate: nothing scored, no streak. */
function expectFreshScore(): void {
  const game = useGameStore.getState();
  expect(game.score).toBe(0);
  expect(game.enemyScore).toBe(0);
  expect(game.kills).toBe(0);
  expect(game.escapes).toBe(0);
  expect(game.streak).toBe(0);
  expect(game.multiplier).toBe(1);
  expect(game.bestStreak).toBe(0);
  expect(game.streakBreaks).toBe(0);
  expect(game.lives).toBe(GAME_CONFIG.PLAYER_START_LIVES);
}

describe('resetRun', () => {
  it('leaves nothing behind for play-again', () => {
    playABit();
    expect(gameClock.elapsed).toBeGreaterThan(0);
    expect(sectorDirector.sector).toBe(2);
    expect(sectorDirector.spawned).toBeGreaterThan(8);
    expect(useRunStore.getState().sector).toBe(2);
    expect(usePlayerStore.getState().isInvulnerable).toBe(true);
    expect(useEnemyStore.getState().enemies.length).toBeGreaterThan(0);
    expect(collisionState.invulnerableUntil).toBeGreaterThan(0);
    expect(collisionState.lastSeenZ.size).toBeGreaterThan(0);
    // The hit in playABit ended the streak, but the run's best is still held
    expect(useGameStore.getState().score).toBeGreaterThan(0);
    expect(useGameStore.getState().bestStreak).toBe(5);
    expect(useGameStore.getState().streakBreaks).toBe(1);

    resetRun();
    useGameStore.getState().startGame();

    expectCleanRunState();
    expect(useGameStore.getState().phase).toBe('playing');
    expectFreshScore();
  });

  it('leaves nothing behind for quit-to-menu', () => {
    playABit();
    useGameStore.getState().pauseGame();

    resetRun();
    useGameStore.getState().resetGame();

    expectCleanRunState();
    expect(useGameStore.getState().phase).toBe('menu');
    expectFreshScore();
  });

  it('quit-to-menu mid-streak, then start: the new run begins at x1', () => {
    playABit();
    // Build a live streak (the hit in playABit ended the earlier one) and
    // quit from the pause screen with the multiplier still up
    for (let i = 0; i < 9; i++) useGameStore.getState().registerKill(false);
    expect(useGameStore.getState().multiplier).toBe(3);
    useGameStore.getState().pauseGame();
    expect(useGameStore.getState().multiplier).toBe(3); // pausing changes nothing

    resetRun();
    useGameStore.getState().resetGame();
    resetRun();
    useGameStore.getState().startGame();

    expectCleanRunState();
    expectFreshScore();
    // The first kill of the new run is worth exactly the base points
    expect(useGameStore.getState().registerKill(false).points).toBe(
      GAME_CONFIG.POINTS_PER_ENEMY
    );
  });

  it('the next run spawns enemy-0 at once and the old invulnerability is gone', () => {
    playABit();
    resetRun();
    useGameStore.getState().startGame();

    frame();
    expect(useEnemyStore.getState().enemies.map((e) => e.id)).toEqual(['enemy-0']);
    useEnemyStore.getState().clearEnemies();

    // A hit on the first frame of the new run gets the full window, counted
    // from the new clock - not cut short or stretched by the old run's expiry.
    const ship = usePlayerStore.getState().position;
    useEnemyStore.getState().addEnemy({
      ...createEnemy('enemy-rammer'),
      position: { ...ship },
    });
    checkCollisions();
    expect(usePlayerStore.getState().isInvulnerable).toBe(true);

    advanceGameClock(0.1);
    checkCollisions();
    expect(usePlayerStore.getState().isInvulnerable).toBe(true);

    for (let t = 0; t < GAME_CONFIG.PLAYER_INVULN_MS / 1000; t += 0.1) {
      advanceGameClock(0.1);
      checkCollisions();
    }
    expect(usePlayerStore.getState().isInvulnerable).toBe(false);
  });

  it('a reused invader id is not swept from where it was in the last run', () => {
    // Run 1 is quit with enemy-0 close to the ship and a bullet far down the lane
    resetRun(); // start from a known state whatever ran before
    useGameStore.getState().startGame();
    advanceGameClock(0.016);
    useEnemyStore.getState().addEnemy({
      ...createEnemy('enemy-0'),
      position: { x: 3, y: 2, z: -2 },
    });
    useBulletStore.getState().addBullet({
      ...createPlayerBullet({ x: 3, y: 2, z: 0 }),
      id: 'bullet-a',
      position: { x: 3, y: 2, z: -40 },
    });
    checkCollisions();
    expect(useGameStore.getState().kills).toBe(0);

    resetRun();
    useGameStore.getState().startGame();

    // Run 2: the same two ids, on opposite sides of where they used to be.
    // Positions kept from run 1 would make it look like they crossed.
    advanceGameClock(0.016);
    useEnemyStore.getState().addEnemy({
      ...createEnemy('enemy-0'),
      position: { x: 3, y: 2, z: -40 },
    });
    useBulletStore.getState().addBullet({
      ...createPlayerBullet({ x: 3, y: 2, z: 0 }),
      id: 'bullet-a',
      position: { x: 3, y: 2, z: -2 },
    });
    checkCollisions();

    expect(useGameStore.getState().kills).toBe(0);
    expect(useEnemyStore.getState().enemies).toHaveLength(1);
    expect(useBulletStore.getState().bullets).toHaveLength(1);
  });

  it('start, play-again and quit-then-start all open on SECTOR 1 with an immediate spawn', () => {
    const expectFreshSectorOne = () => {
      // Before the first frame: the HUD already reads sector 1, no banner yet
      expect(useRunStore.getState().sector).toBe(1);
      expect(useRunStore.getState().banner).toEqual({ kind: 'none' });

      frame();
      expect(useRunStore.getState().sector).toBe(1);
      expect(useRunStore.getState().banner).toEqual({ kind: 'start', sector: 1 });
      const enemies = useEnemyStore.getState().enemies;
      expect(enemies.map((e) => e.id)).toEqual(['enemy-0']);
      // Sector 1 invaders move at the base speeds
      expect(enemies[0].approachSpeed).toBe(GAME_CONFIG.ENEMY_APPROACH_SPEED);
      expect(enemies[0].attackSpeed).toBe(GAME_CONFIG.ENEMY_ATTACK_SPEED);
      expect(sectorDirector.plan).toHaveLength(SECTORS.baseEnemies);
    };

    // Start
    resetRun();
    useGameStore.getState().startGame();
    expectFreshSectorOne();

    // Play again, from deep in a run
    playABit();
    useGameStore.getState().endGame();
    resetRun();
    useGameStore.getState().startGame();
    expectFreshSectorOne();

    // Quit to menu from a pause, then start
    playABit();
    useGameStore.getState().pauseGame();
    resetRun();
    useGameStore.getState().resetGame();
    resetRun();
    useGameStore.getState().startGame();
    expectFreshSectorOne();
  });

  it('a clean sector pays 500 x n once, flat, and the banner says so', () => {
    resetRun();
    useGameStore.getState().startGame();
    frame();

    clearCurrentSector();
    expect(useGameStore.getState().score).toBe(SECTORS.cleanBonusPerSector);
    expect(useRunStore.getState().banner).toEqual({
      kind: 'clear',
      sector: 1,
      bonus: SECTORS.cleanBonusPerSector,
      perfect: true,
    });
    // Still sector 1 on the HUD until the breather is over
    expect(useRunStore.getState().sector).toBe(1);

    // The breather: no spawns, no second award, the banner stays up
    const clearedAt = gameClock.elapsed;
    while (gameClock.elapsed < clearedAt + SECTORS.breatherMs / 1000 - 0.05) {
      frame();
      expect(useEnemyStore.getState().enemies).toEqual([]);
      expect(useRunStore.getState().banner.kind).toBe('clear');
    }
    expect(useGameStore.getState().score).toBe(SECTORS.cleanBonusPerSector);

    // Then sector 2 opens with its banner and an immediate spawn
    for (let i = 0; i < 10 && useRunStore.getState().sector === 1; i++) frame();
    expect(useRunStore.getState().sector).toBe(2);
    expect(useRunStore.getState().banner).toEqual({ kind: 'start', sector: 2 });
    expect(useEnemyStore.getState().enemies).toHaveLength(1);
    expect(sectorDirector.plan).toHaveLength(SECTORS.baseEnemies + SECTORS.enemiesPerSector);

    // A streak does not multiply the bonus: sector 2 clean at x3 pays 1000
    for (let i = 0; i < 9; i++) useGameStore.getState().registerKill(false);
    expect(useGameStore.getState().multiplier).toBe(3);
    const before = useGameStore.getState().score;
    clearCurrentSector();
    expect(useGameStore.getState().score - before).toBe(2 * SECTORS.cleanBonusPerSector);
  });

  it('a sector with an escape pays no bonus', () => {
    resetRun();
    useGameStore.getState().startGame();
    frame();
    useGameStore.getState().enemyEscaped();

    clearCurrentSector();
    expect(useGameStore.getState().score).toBe(0);
    expect(useRunStore.getState().banner).toEqual({
      kind: 'clear',
      sector: 1,
      bonus: 0,
      perfect: false,
    });
  });

  it('the SECTOR n banner comes down after introMs of game time, not while paused', () => {
    resetRun();
    useGameStore.getState().startGame();
    frame();
    expect(useRunStore.getState().banner.kind).toBe('start');

    // Paused half way, for much longer than the banner lasts: nothing moves
    while (gameClock.elapsed < SECTORS.introMs / 2000) frame();
    const pausedAt = gameClock.elapsed;
    useGameStore.getState().pauseGame();
    for (let i = 0; i < 500; i++) frame();
    expect(gameClock.elapsed).toBe(pausedAt);
    expect(useRunStore.getState().banner.kind).toBe('start');
    expect(useEnemyStore.getState().enemies).toHaveLength(1);
    useGameStore.getState().resumeGame();

    while (gameClock.elapsed < SECTORS.introMs / 1000 - 0.02) {
      frame();
      expect(useRunStore.getState().banner.kind).toBe('start');
    }
    frame();
    frame();
    expect(useRunStore.getState().banner).toEqual({ kind: 'none' });
  });

  it('a pause during the breather resumes exactly where it was', () => {
    resetRun();
    useGameStore.getState().startGame();
    frame();
    clearCurrentSector();
    const clearedAt = gameClock.elapsed;

    // One second into the breather, pause for a long while
    while (gameClock.elapsed < clearedAt + 1) frame();
    useGameStore.getState().pauseGame();
    for (let i = 0; i < 1000; i++) frame();
    expect(useRunStore.getState().banner.kind).toBe('clear');
    expect(useRunStore.getState().sector).toBe(1);
    useGameStore.getState().resumeGame();

    // The other two seconds still have to pass
    while (gameClock.elapsed < clearedAt + SECTORS.breatherMs / 1000 - 0.05) {
      frame();
      expect(useRunStore.getState().sector).toBe(1);
      expect(useEnemyStore.getState().enemies).toEqual([]);
    }
    for (let i = 0; i < 10 && useRunStore.getState().sector === 1; i++) frame();
    expect(useRunStore.getState().sector).toBe(2);
    expect(gameClock.elapsed - clearedAt).toBeGreaterThanOrEqual(SECTORS.breatherMs / 1000);
    expect(gameClock.elapsed - clearedAt).toBeLessThan(SECTORS.breatherMs / 1000 + 0.05);
  });

  it('spawns land inside narrow play bounds', () => {
    const designed = usePlayAreaStore.getState().bounds;
    usePlayAreaStore.getState().setBounds({ minX: -3.2, maxX: 3.2, minY: 0.5, maxY: 8 });
    try {
      resetRun();
      useGameStore.getState().startGame();
      for (let i = 0; i < 100; i++) frame(0.1);
      const enemies = useEnemyStore.getState().enemies;
      expect(enemies.length).toBeGreaterThan(3);
      for (const enemy of enemies) {
        expect(enemy.position.x).toBeGreaterThanOrEqual(-3.2);
        expect(enemy.position.x).toBeLessThanOrEqual(3.2);
        expect(enemy.position.y).toBeGreaterThanOrEqual(GAME_CONFIG.ENEMY_SPAWN_Y_RANGE.min);
        expect(enemy.position.y).toBeLessThanOrEqual(GAME_CONFIG.ENEMY_SPAWN_Y_RANGE.max);
        expect(enemy.position.z).toBe(GAME_CONFIG.ENEMY_SPAWN_Z);
      }
    } finally {
      usePlayAreaStore.getState().setBounds(designed);
      resetRun();
    }
  });

  it('keeps the chosen ship', () => {
    usePlayerStore.getState().setShipId('tie-fighter');
    playABit();
    resetRun();
    expect(usePlayerStore.getState().selectedShipId).toBe('tie-fighter');
  });
});

describe('resetRun: enemy fire', () => {
  it('returns the fire control to the quiet start of a run', () => {
    enemyFire.nextPickAtMs = 99_999;
    enemyFire.pending = { id: 'enemy-3', fireAtMs: 100_500 };
    enemyFire.lastShotAtMs.set('enemy-3', 90_000);

    resetRun();

    expect(enemyFire.nextPickAtMs).toBe(FIRE_CONFIG.ENEMY_FIRE.firstShotDelayMs);
    expect(enemyFire.pending).toBeNull();
    expect(enemyFire.lastShotAtMs.size).toBe(0);
  });
});
