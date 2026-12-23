/**
 * Collision System - Handles all collision detection
 *
 * Uses simple AABB (Axis-Aligned Bounding Box) collision detection that also
 * looks at last frame's z positions, so fast closing speeds can't tunnel
 * (the math lives in collisionMath.ts).
 * Called every frame from GameLoop.
 *
 * PATTERN: System function accessed outside React
 * - Uses getState() to read stores without subscribing
 * - Modifies state directly via store actions
 * - No React re-renders during collision checks
 */

import { useEnemyStore } from '../stores/enemyStore';
import { useBulletStore } from '../stores/bulletStore';
import { usePlayerStore } from '../stores/playerStore';
import { useGameStore } from '../stores/gameStore';
import { useEffectsStore } from '../stores/effectsStore';
import { playSfx } from '../audio/soundManager';
import { GAME_CONFIG } from '../config';
import { getShipConfig } from '../config';
import { getInvaderConfig } from '../config/enemyConfigs';
import { traceEnemy } from '../ai/trace';
import type { Vector3 } from '../types/game.types';
import { gameClock } from '../game/gameClock';
import { boxesIntersectOrPassed, sweptBoxesIntersect, type Hitbox } from './collisionMath';
import { killPitchRate } from './scoring';

// Per-run state carried between frames. Module-level and exported as one
// plain object (like gameClock / sectorDirector) so resetRun's tests can see that
// nothing is left behind; cleared by resetCollisionState.
export const collisionState = {
  // Where each bullet and invader was the last time we looked, keyed by id
  // ("bullet-…" / "enemy-…" never clash)
  lastSeenZ: new Map<string, number>(),
  // Game-clock time (seconds) at which post-hit invulnerability ends
  invulnerableUntil: 0,
};

// Scratch map swapped with lastSeenZ every frame, so entries for despawned
// entities fall out without allocating per frame
let nextSeenZ = new Map<string, number>();

/** Forget everything carried between frames. Called by resetRun(). */
export function resetCollisionState(): void {
  collisionState.lastSeenZ.clear();
  nextSeenZ.clear();
  collisionState.invulnerableUntil = 0;
}

/**
 * Main collision check function
 * Called every frame from GameLoop
 */
export function checkCollisions(): void {
  // Get current state from all stores (no subscription, just snapshot)
  const enemies = useEnemyStore.getState().enemies;
  const bullets = useBulletStore.getState().bullets;
  const playerState = usePlayerStore.getState();
  const playerPos = playerState.position;
  const shipConfig = getShipConfig(playerState.selectedShipId);

  // Get store actions
  const removeEnemy = useEnemyStore.getState().removeEnemy;
  const removeBullet = useBulletStore.getState().removeBullet;
  const registerKill = useGameStore.getState().registerKill;
  const loseLife = useGameStore.getState().loseLife;
  const setInvulnerable = usePlayerStore.getState().setInvulnerable;
  const spawnExplosion = useEffectsStore.getState().spawnExplosion;
  const spawnFloater = useEffectsStore.getState().spawnFloater;
  const addTrauma = useEffectsStore.getState().addTrauma;

  // Post-hit invulnerability runs out on the game clock (not a wall-clock
  // timer), so it holds through a pause and can't leak into the next run
  let hitInvulnerable = playerState.isInvulnerable;
  if (hitInvulnerable && gameClock.elapsed >= collisionState.invulnerableUntil) {
    setInvulnerable(false);
    hitInvulnerable = false;
  }
  const isInvulnerable = hitInvulnerable || playerState.isBarrelRolling;

  // Last frame's positions (read once: the map is swapped at the end)
  const lastSeenZ = collisionState.lastSeenZ;

  // Define hitbox sizes
  const { BULLET_SIZE } = GAME_CONFIG;

  // Player hitbox from ship config
  const playerHitbox: Hitbox = {
    x: playerPos.x,
    y: playerPos.y,
    z: playerPos.z,
    width: shipConfig.hitbox.width,
    height: shipConfig.hitbox.height,
    depth: shipConfig.hitbox.depth,
  };

  // Track entities to remove (avoid modifying arrays while iterating)
  const bulletsToRemove = new Set<string>();
  const enemiesToRemove = new Set<string>();

  // The ship takes a hit (a ramming invader or a bolt): a life, the feedback,
  // and a spell of invulnerability
  let playerHit = false;
  const hitPlayer = (at: Vector3, burstColor: string) => {
    playerHit = true;
    loseLife();

    // Feedback: burst at the impact, heavy shake, explosion layered under
    // the hit tone for weight
    spawnExplosion(at, burstColor);
    addTrauma(GAME_CONFIG.SCREEN_SHAKE.traumaPerHit);
    playSfx('explosion');
    playSfx('playerHit');

    // Brief invulnerability (expires at the top of a later frame)
    setInvulnerable(true);
    collisionState.invulnerableUntil =
      gameClock.elapsed + GAME_CONFIG.PLAYER_INVULN_MS / 1000;
  };

  // Check bullet-enemy collisions
  for (const bullet of bullets) {
    // Only player bullets damage enemies
    if (bullet.ownerId !== 'player') continue;

    const bulletHitbox: Hitbox = {
      x: bullet.position.x,
      y: bullet.position.y,
      z: bullet.position.z,
      width: BULLET_SIZE.x,
      height: BULLET_SIZE.y,
      depth: BULLET_SIZE.z,
    };
    // First sighting has no history: fall back to "didn't move"
    const bulletPrevZ = lastSeenZ.get(bullet.id) ?? bullet.position.z;

    for (const enemy of enemies) {
      // Skip if already marked for removal
      if (enemiesToRemove.has(enemy.id)) continue;

      const invaderHitbox = getInvaderConfig(enemy.invaderType).hitbox;
      const enemyHitbox: Hitbox = {
        x: enemy.position.x,
        y: enemy.position.y,
        z: enemy.position.z,
        width: invaderHitbox.width,
        height: invaderHitbox.height,
        depth: invaderHitbox.depth,
      };

      const enemyPrevZ = lastSeenZ.get(enemy.id) ?? enemy.position.z;

      if (sweptBoxesIntersect(bulletHitbox, bulletPrevZ, enemyHitbox, enemyPrevZ)) {
        // Hit! Mark both for removal
        bulletsToRemove.add(bullet.id);
        enemiesToRemove.add(enemy.id);

        // Score and count the kill. Shooting an invader that has already
        // started its dive is an intercept and pays extra.
        const intercept = enemy.phase === 'attacking';
        const { points, multiplier } = registerKill(intercept);
        traceEnemy('kill', { id: enemy.id });

        // Feedback: particle burst in the invader's color, a floater with the
        // points actually awarded, small screen kick, and an explosion that
        // climbs in pitch with the streak multiplier
        spawnExplosion(enemy.position, getInvaderConfig(enemy.invaderType).explosionColor);
        if (intercept) {
          spawnFloater(enemy.position, `INTERCEPT +${points}`, 'intercept');
        } else {
          spawnFloater(enemy.position, `+${points}`);
        }
        addTrauma(GAME_CONFIG.SCREEN_SHAKE.traumaPerKill);
        playSfx('explosion', killPitchRate(multiplier));

        // Bullet can only hit one enemy
        break;
      }
    }
  }

  // Check enemy-player collisions
  if (!isInvulnerable) {
    for (const enemy of enemies) {
      // Skip if already marked for removal
      if (enemiesToRemove.has(enemy.id)) continue;

      const invaderHitbox = getInvaderConfig(enemy.invaderType).hitbox;
      const enemyHitbox: Hitbox = {
        x: enemy.position.x,
        y: enemy.position.y,
        z: enemy.position.z,
        width: invaderHitbox.width,
        height: invaderHitbox.height,
        depth: invaderHitbox.depth,
      };

      const enemyPrevZ = lastSeenZ.get(enemy.id) ?? enemy.position.z;

      // The plain end-of-frame test, plus an invader that stepped clean through
      // the ship (which never moves in z). Not the full sweep bullets get: the
      // ship moves sideways and its roll / invulnerability can end between
      // frames, so last frame's z overlap must not be replayed against this
      // frame's x/y - that would hit with an invader that has already gone by.
      if (boxesIntersectOrPassed(playerHitbox, playerHitbox.z, enemyHitbox, enemyPrevZ)) {
        // Collision with player!
        enemiesToRemove.add(enemy.id);
        hitPlayer(enemy.position, GAME_CONFIG.COLORS.bullet);

        // Only one collision per frame
        break;
      }
    }
  }

  // Check enemy-bolt vs player. After the invader check, and skipped if that
  // already cost a life this frame: one hit per frame, then invulnerability.
  // A rolling or blinking ship lets bolts pass through (they are not removed),
  // the same way it phases through a diving invader.
  if (!isInvulnerable && !playerHit) {
    const { boltSize, color } = GAME_CONFIG.ENEMY_FIRE;
    for (const bolt of bullets) {
      if (bolt.ownerId === 'player') continue;

      const boltHitbox: Hitbox = {
        x: bolt.position.x,
        y: bolt.position.y,
        z: bolt.position.z,
        width: boltSize.x,
        height: boltSize.y,
        depth: boltSize.z,
      };
      const boltPrevZ = lastSeenZ.get(bolt.id) ?? bolt.position.z;

      // Same test as a diving invader: overlapping now, or stepped clean
      // through the ship this frame (see the note above on why not a full sweep)
      if (boxesIntersectOrPassed(playerHitbox, playerHitbox.z, boltHitbox, boltPrevZ)) {
        bulletsToRemove.add(bolt.id);
        hitPlayer(bolt.position, color);
        break;
      }
    }
  }

  // Remember where everything is now, for next frame's swept test
  for (const bullet of bullets) nextSeenZ.set(bullet.id, bullet.position.z);
  for (const enemy of enemies) nextSeenZ.set(enemy.id, enemy.position.z);
  collisionState.lastSeenZ = nextSeenZ;
  nextSeenZ = lastSeenZ;
  nextSeenZ.clear();

  // Remove marked entities
  bulletsToRemove.forEach((id) => removeBullet(id));
  enemiesToRemove.forEach((id) => removeEnemy(id));
}
