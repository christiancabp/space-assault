import { beforeEach, describe, expect, it, vi } from 'vitest';

// Browser-only side effects the collision system triggers; not under test here
vi.mock('../audio/soundManager', () => ({ playSfx: vi.fn() }));
vi.mock('../ai/trace', () => ({ traceEnemy: vi.fn() }));

import { checkCollisions, collisionState, resetCollisionState } from './collisionSystem';
import { playSfx } from '../audio/soundManager';
import { advanceGameClock, gameClock, resetGameClock } from '../game/gameClock';
import { useGameStore } from '../stores/gameStore';
import { usePlayerStore } from '../stores/playerStore';
import { useEnemyStore } from '../stores/enemyStore';
import { useBulletStore, createEnemyBolt } from '../stores/bulletStore';
import { useEffectsStore } from '../stores/effectsStore';
import { GAME_CONFIG, getShipConfig } from '../config';
import type { Bullet, Enemy, EnemyPhase } from '../types/game.types';

const FRAME = GAME_CONFIG.MAX_FRAME_DELTA; // 0.1 s, the worst frame the clock allows
const STEP_60 = 1 / 60; // a normal frame

const shipHitbox = () => getShipConfig(usePlayerStore.getState().selectedShipId).hitbox;
// How far (center to center, in z) an invader1 can be from the ship and still touch it
const shipZReach = () => (shipHitbox().depth + 1.2) / 2;

function makeEnemy(
  id: string,
  x: number,
  y: number,
  z: number,
  phase: EnemyPhase = 'attacking'
): Enemy {
  return {
    id,
    position: { x, y, z },
    velocity: { x: 0, y: 0, z: GAME_CONFIG.ENEMY_ATTACK_SPEED },
    health: 1,
    phase,
    invaderType: 'invader1', // 1.76 x 1.28 x 1.2
    approachSpeed: GAME_CONFIG.ENEMY_APPROACH_SPEED,
    attackSpeed: GAME_CONFIG.ENEMY_ATTACK_SPEED,
  };
}

function makeBullet(id: string, x: number, y: number, z: number): Bullet {
  return {
    id,
    position: { x, y, z },
    velocity: { x: 0, y: 0, z: -GAME_CONFIG.BULLET_SPEED },
    ownerId: 'player',
  };
}

const moveEnemy = (id: string, z: number) => {
  const enemy = useEnemyStore.getState().enemies.find((e) => e.id === id);
  if (!enemy) throw new Error(`no enemy ${id}`);
  useEnemyStore.getState().updateEnemyPosition(id, { ...enemy.position, z });
};

const moveBullet = (id: string, z: number) => {
  const bullet = useBulletStore.getState().bullets.find((b) => b.id === id);
  if (!bullet) throw new Error(`no bullet ${id}`);
  useBulletStore.getState().updateBulletPosition(id, { ...bullet.position, z });
};

/** One frame of play: the clock steps, then collisions run (GameLoop's order). */
function frame(delta: number = FRAME): void {
  advanceGameClock(delta);
  checkCollisions();
}

/** Put an invader and a bullet on top of each other and play the frame that kills it. */
let shot = 0;
function shootDown(phase: EnemyPhase): void {
  shot += 1;
  useEnemyStore.getState().addEnemy(makeEnemy(`enemy-s${shot}`, 3, 2, -20, phase));
  useBulletStore.getState().addBullet(makeBullet(`bullet-s${shot}`, 3, 2, -19.5));
  frame();
}

const floaters = () => useEffectsStore.getState().floaters;
const lastFloater = () => floaters()[floaters().length - 1];
// The playback-rate factor the most recent explosion was played with
const lastExplosionRate = () =>
  vi.mocked(playSfx).mock.calls.filter(([name]) => name === 'explosion').at(-1)?.[1];

describe('checkCollisions', () => {
  beforeEach(() => {
    useEnemyStore.getState().clearEnemies();
    useBulletStore.getState().clearBullets();
    useEffectsStore.getState().clearEffects();
    usePlayerStore.getState().resetPlayer();
    resetGameClock();
    resetCollisionState();
    useGameStore.getState().startGame();
    vi.mocked(playSfx).mockClear();
  });

  it('kills an invader a bullet overlaps, scoring and counting the kill', () => {
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-0', 3, 2, -20, 'approaching'));
    useBulletStore.getState().addBullet(makeBullet('bullet-a', 3, 2, -19.5));

    frame();

    expect(useEnemyStore.getState().enemies).toHaveLength(0);
    expect(useBulletStore.getState().bullets).toHaveLength(0);
    expect(useGameStore.getState().kills).toBe(1);
    expect(useGameStore.getState().score).toBe(GAME_CONFIG.POINTS_PER_ENEMY);
  });

  it('does not let a bullet tunnel through a diving invader on a 0.1 s frame', () => {
    // 2.75 apart, closing at 55 u/s: after one 0.1 s frame they have swapped
    // sides and are 2.75 apart again - never overlapping at a frame boundary.
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-0', 3, 2, -12.75));
    useBulletStore.getState().addBullet(makeBullet('bullet-a', 3, 2, -10));
    frame();
    expect(useGameStore.getState().kills).toBe(0);

    moveBullet('bullet-a', -10 - GAME_CONFIG.BULLET_SPEED * FRAME);
    moveEnemy('enemy-0', -12.75 + GAME_CONFIG.ENEMY_ATTACK_SPEED * FRAME);
    frame();

    expect(useEnemyStore.getState().enemies).toHaveLength(0);
    expect(useBulletStore.getState().bullets).toHaveLength(0);
    expect(useGameStore.getState().kills).toBe(1);
  });

  it('still misses when the bullet passes just beside the invader', () => {
    // Half widths sum to (0.1 + 1.76) / 2 = 0.93
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-0', 3, 2, -12.75));
    useBulletStore.getState().addBullet(makeBullet('bullet-a', 3.95, 2, -10));
    frame();

    moveBullet('bullet-a', -14);
    moveEnemy('enemy-0', -11.25);
    frame();

    expect(useEnemyStore.getState().enemies).toHaveLength(1);
    expect(useBulletStore.getState().bullets).toHaveLength(1);
    expect(useGameStore.getState().kills).toBe(0);
  });

  it('one bullet destroys only one invader', () => {
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-0', 3, 2, -20));
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-1', 3, 2, -20.5));
    useBulletStore.getState().addBullet(makeBullet('bullet-a', 3, 2, -20));

    frame();

    expect(useEnemyStore.getState().enemies.map((e) => e.id)).toEqual(['enemy-1']);
    expect(useGameStore.getState().kills).toBe(1);
  });

  it('an invader reaching the ship costs a life and starts invulnerability', () => {
    const ship = usePlayerStore.getState().position;
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-0', ship.x, ship.y, ship.z));

    frame();

    expect(useGameStore.getState().lives).toBe(GAME_CONFIG.PLAYER_START_LIVES - 1);
    expect(usePlayerStore.getState().isInvulnerable).toBe(true);
    expect(useEnemyStore.getState().enemies).toHaveLength(0);
    expect(useGameStore.getState().kills).toBe(0); // ramming is not a kill
  });

  it('invulnerability lasts PLAYER_INVULN_MS of game time and blocks hits meanwhile', () => {
    const ship = usePlayerStore.getState().position;
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-0', ship.x, ship.y, ship.z));
    frame();
    const hitAt = gameClock.elapsed;
    const livesAfterHit = useGameStore.getState().lives;

    // A second invader sits on the ship for the whole invulnerable window
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-1', ship.x, ship.y, ship.z));
    while (gameClock.elapsed + FRAME < hitAt + GAME_CONFIG.PLAYER_INVULN_MS / 1000 - 1e-9) {
      frame();
      expect(usePlayerStore.getState().isInvulnerable).toBe(true);
      expect(useGameStore.getState().lives).toBe(livesAfterHit);
    }

    // The frame that crosses the expiry: vulnerable again, and the invader connects
    frame();
    frame();
    expect(useGameStore.getState().lives).toBe(livesAfterHit - 1);
  });

  it('invulnerability does not run down while the clock is frozen (paused)', () => {
    const ship = usePlayerStore.getState().position;
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-0', ship.x, ship.y, ship.z));
    frame();
    expect(usePlayerStore.getState().isInvulnerable).toBe(true);

    // However many times it is asked with no game time passing, it holds
    for (let i = 0; i < 1000; i++) checkCollisions();
    expect(usePlayerStore.getState().isInvulnerable).toBe(true);

    // ...and then expires once the game time has actually been played
    for (let t = 0; t < GAME_CONFIG.PLAYER_INVULN_MS / 1000 + FRAME; t += FRAME) frame();
    expect(usePlayerStore.getState().isInvulnerable).toBe(false);
  });

  it('a barrel roll phases through an invader', () => {
    const ship = usePlayerStore.getState().position;
    usePlayerStore.getState().setBarrelRolling(true);
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-0', ship.x, ship.y, ship.z));

    frame();

    expect(useGameStore.getState().lives).toBe(GAME_CONFIG.PLAYER_START_LIVES);
    expect(useEnemyStore.getState().enemies).toHaveLength(1);
  });

  it('a stationary bullet is hit by an invader that steps right over it', () => {
    // Only the invader moves, so only its previous z can show the crossing.
    // Combined half depths are (0.4 + 1.2) / 2 = 0.8; it goes from 2 in front
    // of the bullet to 2 behind it.
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-0', 3, 2, -12));
    useBulletStore.getState().addBullet(makeBullet('bullet-a', 3, 2, -10));
    frame();
    expect(useGameStore.getState().kills).toBe(0);

    moveEnemy('enemy-0', -8);
    frame();

    expect(useGameStore.getState().kills).toBe(1);
    expect(useEnemyStore.getState().enemies).toHaveLength(0);
  });

  it('an invader that steps clean through the ship in one frame costs a life', () => {
    // Faster than anything in the game today (1.5 units per clamped frame
    // can't clear even the shallowest ship) - guards the invader-side history.
    const ship = usePlayerStore.getState().position;
    const reach = shipZReach();
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-0', ship.x, ship.y, ship.z - reach - 0.5));
    frame();
    expect(useGameStore.getState().lives).toBe(GAME_CONFIG.PLAYER_START_LIVES);

    moveEnemy('enemy-0', ship.z + reach + 0.5);
    frame();

    expect(useGameStore.getState().lives).toBe(GAME_CONFIG.PLAYER_START_LIVES - 1);
    expect(useEnemyStore.getState().enemies).toHaveLength(0);
  });

  it('an invader already past the ship when a roll ends does not hit', () => {
    // Frame 1: mid-roll, invader inside the ship's z-range - phased through.
    // Frame 2: roll over, invader one 60 fps step further and out of reach.
    // Its old overlap must not be replayed against the now-hittable ship.
    const ship = usePlayerStore.getState().position;
    const reach = shipZReach();
    usePlayerStore.getState().setBarrelRolling(true);
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-0', ship.x, ship.y, ship.z + reach - 0.1));
    frame(STEP_60);

    usePlayerStore.getState().setBarrelRolling(false);
    moveEnemy('enemy-0', ship.z + reach - 0.1 + GAME_CONFIG.ENEMY_ATTACK_SPEED * STEP_60);
    frame(STEP_60);

    expect(useGameStore.getState().lives).toBe(GAME_CONFIG.PLAYER_START_LIVES);
    expect(useEnemyStore.getState().enemies).toHaveLength(1);
  });

  it('sliding into the lane of an invader that has just gone past does not hit', () => {
    const ship = usePlayerStore.getState().position;
    const reach = shipZReach();
    const halfWidths = (shipHitbox().width + 1.76) / 2;
    // Frame 1: invader level with the ship in z, ship just outside its lane
    usePlayerStore.getState().setPosition({ x: ship.x - halfWidths - 0.1, y: ship.y });
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-0', ship.x, ship.y, ship.z + reach - 0.1));
    frame(STEP_60);
    expect(useGameStore.getState().lives).toBe(GAME_CONFIG.PLAYER_START_LIVES);

    // Frame 2: ship has moved into the lane, invader has cleared it
    usePlayerStore.getState().setPosition({ x: ship.x - halfWidths + 0.1, y: ship.y });
    moveEnemy('enemy-0', ship.z + reach - 0.1 + GAME_CONFIG.ENEMY_ATTACK_SPEED * STEP_60);
    frame(STEP_60);

    expect(useGameStore.getState().lives).toBe(GAME_CONFIG.PLAYER_START_LIVES);
    expect(useEnemyStore.getState().enemies).toHaveLength(1);
  });

  it('an invader already past the ship when invulnerability runs out does not hit', () => {
    const ship = usePlayerStore.getState().position;
    const reach = shipZReach();
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-0', ship.x, ship.y, ship.z));
    frame(STEP_60); // the hit that starts the window
    const livesAfterHit = useGameStore.getState().lives;

    // Sits inside the ship's z-range for the whole window...
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-1', ship.x, ship.y, ship.z + reach - 0.1));
    while (gameClock.elapsed + STEP_60 < collisionState.invulnerableUntil) frame(STEP_60);
    expect(usePlayerStore.getState().isInvulnerable).toBe(true);

    // ...and steps out of reach on the frame the window ends
    moveEnemy('enemy-1', ship.z + reach - 0.1 + GAME_CONFIG.ENEMY_ATTACK_SPEED * STEP_60);
    frame(STEP_60);

    expect(usePlayerStore.getState().isInvulnerable).toBe(false);
    expect(useGameStore.getState().lives).toBe(livesAfterHit);
    expect(useEnemyStore.getState().enemies.map((e) => e.id)).toEqual(['enemy-1']);
  });

  it('reset forgets last-seen positions, so a reused id cannot sweep across runs', () => {
    // Run 1 ends with enemy-0 far down the lane and a bullet near the ship
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-0', 3, 2, -2));
    useBulletStore.getState().addBullet(makeBullet('bullet-a', 3, 2, -40));
    frame();
    expect(useGameStore.getState().kills).toBe(0);

    // New run: ids restart, entities are elsewhere
    useEnemyStore.getState().clearEnemies();
    useBulletStore.getState().clearBullets();
    resetGameClock();
    resetCollisionState();
    useGameStore.getState().startGame();

    // Same ids, now on opposite sides of where they used to be. A stale
    // "previous z" would make this look like the two crossed.
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-0', 3, 2, -40));
    useBulletStore.getState().addBullet(makeBullet('bullet-a', 3, 2, -2));
    frame();

    expect(useGameStore.getState().kills).toBe(0);
    expect(useEnemyStore.getState().enemies).toHaveLength(1);
  });

  it('reset clears a pending invulnerability expiry; the next hit gets a full window', () => {
    const ship = usePlayerStore.getState().position;
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-0', ship.x, ship.y, ship.z));
    for (let i = 0; i < 5; i++) frame(); // hit lands late in the "run"
    expect(usePlayerStore.getState().isInvulnerable).toBe(true);
    expect(collisionState.invulnerableUntil).toBeGreaterThan(0);

    // New run from zero; then the ship is hit again straight away
    useEnemyStore.getState().clearEnemies();
    usePlayerStore.getState().resetPlayer();
    resetGameClock();
    resetCollisionState();
    useGameStore.getState().startGame();
    expect(usePlayerStore.getState().isInvulnerable).toBe(false);
    expect(collisionState.invulnerableUntil).toBe(0);

    useEnemyStore.getState().addEnemy(makeEnemy('enemy-0', ship.x, ship.y, ship.z));
    frame();
    const hitAt = gameClock.elapsed;
    expect(usePlayerStore.getState().isInvulnerable).toBe(true);

    // It lasts the full window from this hit, not the old run's leftover expiry
    while (gameClock.elapsed + FRAME < hitAt + GAME_CONFIG.PLAYER_INVULN_MS / 1000 - 1e-9) {
      frame();
      expect(usePlayerStore.getState().isInvulnerable).toBe(true);
    }
  });

  it('a kill on an approaching invader pays base x multiplier, with a plain floater', () => {
    for (let i = 0; i < 3; i++) shootDown('approaching');
    expect(useGameStore.getState().score).toBe(300);
    expect(lastFloater().text).toBe('+100');
    expect(lastFloater().variant).toBeUndefined();

    // The fourth straight kill is the first at x2
    shootDown('approaching');

    const game = useGameStore.getState();
    expect(game.score).toBe(500);
    expect(game.kills).toBe(4);
    expect(game.streak).toBe(4);
    expect(game.multiplier).toBe(2);
    expect(lastFloater().text).toBe('+200');
    expect(lastFloater().variant).toBeUndefined();
    expect(floaters()).toHaveLength(4);
  });

  it('a kill on a diving invader is an intercept: double points and an INTERCEPT floater', () => {
    shootDown('attacking');

    expect(useGameStore.getState().score).toBe(200);
    expect(useGameStore.getState().kills).toBe(1); // one invader, whatever it paid
    expect(lastFloater().text).toBe('INTERCEPT +200');
    expect(lastFloater().variant).toBe('intercept');
  });

  it('an intercept at x2 awards 400', () => {
    for (let i = 0; i < 4; i++) shootDown('approaching');
    const before = useGameStore.getState().score;

    shootDown('attacking');

    expect(useGameStore.getState().score - before).toBe(400);
    expect(useGameStore.getState().multiplier).toBe(2);
    expect(lastFloater().text).toBe('INTERCEPT +400');
    expect(lastFloater().variant).toBe('intercept');
    expect(useGameStore.getState().kills).toBe(5);
  });

  it('the explosion pitch steps up with the multiplier, not with the intercept bonus', () => {
    shootDown('attacking'); // x1, even though it is an intercept
    expect(lastExplosionRate()).toBe(1);

    for (let i = 0; i < 3; i++) shootDown('approaching'); // 4th kill: x2
    expect(lastExplosionRate()).toBeCloseTo(1.05, 10);

    for (let i = 0; i < 4; i++) shootDown('approaching'); // 8th kill: x3
    expect(lastExplosionRate()).toBeCloseTo(1.1, 10);
  });

  it('being rammed ends the streak; the next kill is back at x1', () => {
    for (let i = 0; i < 5; i++) shootDown('approaching');
    expect(useGameStore.getState().multiplier).toBe(2);

    const ship = usePlayerStore.getState().position;
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-rammer', ship.x, ship.y, ship.z));
    frame();

    expect(useGameStore.getState().lives).toBe(GAME_CONFIG.PLAYER_START_LIVES - 1);
    expect(useGameStore.getState().streak).toBe(0);
    expect(useGameStore.getState().multiplier).toBe(1);
    expect(useGameStore.getState().bestStreak).toBe(5);
    // The hit's own explosion is not pitched up
    expect(lastExplosionRate()).toBeUndefined();

    const before = useGameStore.getState().score;
    shootDown('approaching');
    expect(useGameStore.getState().score - before).toBe(100);
    expect(lastFloater().text).toBe('+100');
  });

  it('a streak that reaches x2 and is rammed in the same frame still counts as lost', () => {
    for (let i = 0; i < 3; i++) shootDown('approaching');
    expect(useGameStore.getState().streakBreaks).toBe(0);

    // One frame: the 4th straight kill (x2) and an invader on the ship. The
    // multiplier is 1 before and after, so the HUD cannot see it in between.
    const ship = usePlayerStore.getState().position;
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-rammer', ship.x, ship.y, ship.z));
    shootDown('approaching');

    expect(lastFloater().text).toBe('+200'); // the x2 kill was paid
    expect(useGameStore.getState().lives).toBe(GAME_CONFIG.PLAYER_START_LIVES - 1);
    expect(useGameStore.getState().multiplier).toBe(1);
    expect(useGameStore.getState().streakBreaks).toBe(1);
  });
});

describe('checkCollisions: enemy bolts', () => {
  const BOLT = GAME_CONFIG.ENEMY_FIRE;
  const lives = () => useGameStore.getState().lives;
  const bolts = () => useBulletStore.getState().bullets.filter((b) => b.ownerId !== 'player');

  /** A bolt in the ship's lane (or offset from it), at depth z. */
  function addBolt(z: number, dx = 0, dy = 0): string {
    const ship = usePlayerStore.getState().position;
    const bolt = createEnemyBolt({ id: 'enemy-shooter', position: { x: ship.x + dx, y: ship.y + dy, z: z - 1 } });
    useBulletStore.getState().addBullet(bolt);
    return bolt.id;
  }

  beforeEach(() => {
    useEnemyStore.getState().clearEnemies();
    useBulletStore.getState().clearBullets();
    useEffectsStore.getState().clearEffects();
    usePlayerStore.getState().resetPlayer();
    resetGameClock();
    resetCollisionState();
    useGameStore.getState().startGame();
    vi.mocked(playSfx).mockClear();
  });

  it('a bolt keeps its shooter\'s lane and travels toward the ship', () => {
    const bolt = createEnemyBolt({ id: 'enemy-7', position: { x: 3, y: 4, z: -30 } });
    expect(bolt.ownerId).toBe('enemy-7');
    expect(bolt.position).toEqual({ x: 3, y: 4, z: -29 });
    expect(bolt.velocity).toEqual({ x: 0, y: 0, z: BOLT.boltSpeed });
    expect(BOLT.boltSpeed).toBeLessThan(GAME_CONFIG.BULLET_SPEED / 2); // slow on purpose
  });

  it('a bolt reaching the ship costs a life, is removed, and starts invulnerability', () => {
    addBolt(0);
    frame();
    expect(lives()).toBe(GAME_CONFIG.PLAYER_START_LIVES - 1);
    expect(bolts()).toHaveLength(0);
    expect(usePlayerStore.getState().isInvulnerable).toBe(true);
    expect(useEffectsStore.getState().explosions).toHaveLength(1);
    expect(vi.mocked(playSfx).mock.calls.some(([name]) => name === 'playerHit')).toBe(true);
  });

  it('a bolt in another lane passes without a hit and stays in flight', () => {
    const sideways = shipHitbox().width / 2 + BOLT.boltSize.x / 2 + 0.05;
    addBolt(0, sideways);
    frame();
    expect(lives()).toBe(GAME_CONFIG.PLAYER_START_LIVES);
    expect(bolts()).toHaveLength(1);
  });

  it('a bolt passing above or below the ship misses', () => {
    const above = shipHitbox().height / 2 + BOLT.boltSize.y / 2 + 0.05;
    addBolt(0, 0, above);
    frame();
    expect(lives()).toBe(GAME_CONFIG.PLAYER_START_LIVES);
  });

  it('a bolt still short of the ship does not hit yet', () => {
    const reach = (shipHitbox().depth + BOLT.boltSize.z) / 2;
    addBolt(-reach - 0.2);
    frame();
    expect(lives()).toBe(GAME_CONFIG.PLAYER_START_LIVES);
  });

  it('a bolt cannot skip over the ship on a long frame', () => {
    const reach = (shipHitbox().depth + BOLT.boltSize.z) / 2;
    const id = addBolt(-reach - 0.1);
    frame(); // seen just short of the ship
    expect(lives()).toBe(GAME_CONFIG.PLAYER_START_LIVES);
    moveBullet(id, reach + 0.1); // next frame it is already past
    frame();
    expect(lives()).toBe(GAME_CONFIG.PLAYER_START_LIVES - 1);
  });

  it('a barrel roll phases through a bolt, which keeps flying', () => {
    usePlayerStore.getState().setBarrelRolling(true);
    addBolt(0);
    frame();
    expect(lives()).toBe(GAME_CONFIG.PLAYER_START_LIVES);
    expect(bolts()).toHaveLength(1);
  });

  it('post-hit invulnerability blocks a second bolt', () => {
    addBolt(0);
    frame();
    addBolt(0);
    frame(STEP_60);
    expect(lives()).toBe(GAME_CONFIG.PLAYER_START_LIVES - 1);
  });

  it('a ramming invader and a bolt in the same frame cost one life, not two', () => {
    const ship = usePlayerStore.getState().position;
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-rammer', ship.x, ship.y, ship.z));
    addBolt(0);
    frame();
    expect(lives()).toBe(GAME_CONFIG.PLAYER_START_LIVES - 1);
  });

  it('a bolt hit breaks the streak', () => {
    for (let i = 0; i < 5; i++) shootDown('approaching');
    expect(useGameStore.getState().multiplier).toBe(2);
    addBolt(0);
    frame();
    expect(useGameStore.getState().streak).toBe(0);
    expect(useGameStore.getState().multiplier).toBe(1);
  });

  it('bolts do not hurt invaders, and player shots do not hurt the ship', () => {
    const ship = usePlayerStore.getState().position;
    // a bolt sitting on an invader far up the lane
    useEnemyStore.getState().addEnemy(makeEnemy('enemy-far', 5, 3, -30, 'approaching'));
    useBulletStore.getState().addBullet(createEnemyBolt({ id: 'enemy-far', position: { x: 5, y: 3, z: -31 } }));
    // a player shot sitting on the ship
    useBulletStore.getState().addBullet(makeBullet('bullet-own', ship.x, ship.y, ship.z));
    frame();
    expect(useEnemyStore.getState().enemies).toHaveLength(1);
    expect(useGameStore.getState().kills).toBe(0);
    expect(lives()).toBe(GAME_CONFIG.PLAYER_START_LIVES);
  });

  it('the bolt that takes the last life ends the run', () => {
    for (let i = 0; i < GAME_CONFIG.PLAYER_START_LIVES; i++) {
      resetCollisionState();
      usePlayerStore.getState().setInvulnerable(false);
      addBolt(0);
      frame();
    }
    expect(lives()).toBe(0);
    expect(useGameStore.getState().phase).toBe('gameOver');
  });
});
