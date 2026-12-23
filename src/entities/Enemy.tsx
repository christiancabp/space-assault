/**
 * Enemy - Individual enemy entity
 *
 * Implements Galaga-style behavior:
 * - Phase 1 (approaching): Slow, predictable movement toward player
 * - Phase 2 (attacking): Fast dive toward player when close enough
 *
 * PATTERN: Self-managing entity with state machine
 * - Updates own position and phase in useFrame
 * - Removes self when past player
 */

import { useRef, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Enemy as EnemyType } from '../types/game.types';
import { useEnemyStore } from '../stores/enemyStore';
import { useGameStore } from '../stores/gameStore';
import { InvaderModel } from '../invaders/InvaderModel';
import { traceEnemy } from '../ai/trace';
import { gameClock } from '../game/gameClock';
import { GAME_CONFIG } from '../config';

interface EnemyProps {
  enemy: EnemyType;
}

export function Enemy({ enemy }: EnemyProps) {
  const meshRef = useRef<THREE.Group>(null);

  // Store actions
  const removeEnemy = useEnemyStore((state) => state.removeEnemy);
  const updateEnemy = useEnemyStore((state) => state.updateEnemy);

  // Track current phase locally for smooth transitions
  const phaseRef = useRef(enemy.phase);

  // Wind-up glow shown while this invader is about to fire (enemy.charging)
  const chargeRef = useRef<THREE.Mesh>(null);
  const chargeStartedAt = useRef<number | null>(null);

  // Set initial position from props
  useEffect(() => {
    if (meshRef.current) {
      meshRef.current.position.set(
        enemy.position.x,
        enemy.position.y,
        enemy.position.z
      );
    }
    phaseRef.current = enemy.phase;
  }, [enemy.position.x, enemy.position.y, enemy.position.z, enemy.phase]);

  // Get position update action
  const updateEnemyPosition = useEnemyStore((state) => state.updateEnemyPosition);

  // Update position every frame
  useFrame(() => {
    if (!meshRef.current) return;

    // Don't update when paused (stays mounted, frozen in place)
    if (useGameStore.getState().phase !== 'playing') return;

    // Game time, not the raw frame delta: clamped, and zero while paused
    const delta = gameClock.delta;

    // The telegraph: the glow swells over the wind-up so the player can see
    // which lane a bolt is about to come down
    if (chargeRef.current) {
      if (chargeStartedAt.current === null) chargeStartedAt.current = gameClock.elapsed;
      const progress = Math.min(
        1,
        ((gameClock.elapsed - chargeStartedAt.current) * 1000) / GAME_CONFIG.ENEMY_FIRE.telegraphMs
      );
      chargeRef.current.scale.setScalar(0.35 + 1.15 * progress);
    } else {
      chargeStartedAt.current = null;
    }

    const { ENEMY_ATTACK_TRIGGER_Z, DESPAWN_Z } = GAME_CONFIG;

    // Determine speed based on phase. The invader carries its own speeds,
    // given at spawn by the sector it belongs to (later sectors are faster).
    const speed =
      phaseRef.current === 'approaching'
        ? enemy.approachSpeed
        : enemy.attackSpeed;

    // Move toward player (positive Z direction)
    meshRef.current.position.z += speed * delta;

    // Sync position to store for collision detection
    updateEnemyPosition(enemy.id, {
      x: meshRef.current.position.x,
      y: meshRef.current.position.y,
      z: meshRef.current.position.z,
    });

    // Phase transition: switch to attack mode when close enough
    if (
      phaseRef.current === 'approaching' &&
      meshRef.current.position.z > ENEMY_ATTACK_TRIGGER_Z
    ) {
      phaseRef.current = 'attacking';
      updateEnemy(enemy.id, { phase: 'attacking' });
    }

    // Remove when past player — this is an ESCAPE: it wasn't shot (bullets kill in
    // collisionSystem) or collided; it leaked past the ship. Award the enemy.
    if (meshRef.current.position.z > DESPAWN_Z) {
      useGameStore.getState().enemyEscaped();
      traceEnemy('escape', {
        id: enemy.id,
        x: Math.round(meshRef.current.position.x * 100) / 100,
        y: Math.round(meshRef.current.position.y * 100) / 100,
      });
      removeEnemy(enemy.id);
    }
  });

  return (
    <group ref={meshRef}>
      <InvaderModel type={enemy.invaderType} />
      {enemy.charging && (
        <mesh ref={chargeRef} position={[0, 0, 0.9]} scale={0.35}>
          <sphereGeometry args={[GAME_CONFIG.ENEMY_FIRE.boltRadius, 16, 12]} />
          <meshStandardMaterial
            color={GAME_CONFIG.ENEMY_FIRE.color}
            emissive={GAME_CONFIG.ENEMY_FIRE.emissive}
            emissiveIntensity={3}
            toneMapped={false}
          />
        </mesh>
      )}
    </group>
  );
}
