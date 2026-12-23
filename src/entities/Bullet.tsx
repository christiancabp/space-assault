/**
 * Bullet - Individual bullet entity
 *
 * Handles:
 * - Rendering the bullet mesh (small red cube)
 * - Movement based on velocity
 * - Self-removal when out of bounds
 *
 * PATTERN: Self-managing entity
 * - Receives initial position/velocity from props
 * - Updates own position in useFrame
 * - Removes self from store when out of bounds
 */

import { useRef, useEffect, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Bullet as BulletType } from '../types/game.types';
import { useBulletStore } from '../stores/bulletStore';
import { useGameStore } from '../stores/gameStore';
import { gameClock } from '../game/gameClock';
import { GAME_CONFIG } from '../config';
import { LandingRing } from '../effects/LandingRing';

interface BulletProps {
  bullet: BulletType;
}

export function Bullet({ bullet }: BulletProps) {
  // The player's shot is a single mesh, an invader's bolt a small group
  const meshRef = useRef<THREE.Object3D>(null);
  const isBolt = bullet.ownerId !== 'player';
  // Bolt only: its orb + tail, which throb
  const orbRef = useRef<THREE.Group>(null);
  // Where it was launched from. Kept from the first render: bullet.position
  // follows the store, which this component rewrites every frame.
  const [launchZ] = useState(bullet.position.z);
  const removeBullet = useBulletStore((state) => state.removeBullet);

  // Set initial position from props
  useEffect(() => {
    if (meshRef.current) {
      meshRef.current.position.set(
        bullet.position.x,
        bullet.position.y,
        bullet.position.z
      );
    }
  }, [bullet.position.x, bullet.position.y, bullet.position.z]);

  // Get position update action
  const updateBulletPosition = useBulletStore((state) => state.updateBulletPosition);

  // Update position every frame
  useFrame(() => {
    if (!meshRef.current) return;

    // Don't update when paused (stays mounted, frozen in place)
    if (useGameStore.getState().phase !== 'playing') return;

    // Game time, not the raw frame delta: clamped, and zero while paused
    const delta = gameClock.delta;

    // Apply velocity
    meshRef.current.position.x += bullet.velocity.x * delta;
    meshRef.current.position.y += bullet.velocity.y * delta;
    meshRef.current.position.z += bullet.velocity.z * delta;

    // Sync position to store for collision detection
    updateBulletPosition(bullet.id, {
      x: meshRef.current.position.x,
      y: meshRef.current.position.y,
      z: meshRef.current.position.z,
    });

    if (isBolt) {
      // The orb throbs so it reads as live and dangerous, not as scenery
      orbRef.current?.scale.setScalar(1 + 0.14 * Math.sin(gameClock.elapsed * 16));
    }

    // Check bounds - remove if out of play area. A bolt goes just behind the
    // ship (it can no longer hit anything); a shot goes at the far end.
    const z = meshRef.current.position.z;
    const behindLimit = isBolt ? GAME_CONFIG.ENEMY_FIRE.despawnZ : GAME_CONFIG.DESPAWN_Z;
    if (z < GAME_CONFIG.BULLET_DESPAWN_Z || z > behindLimit) {
      removeBullet(bullet.id);
    }
  });

  const { BULLET_SIZE, COLORS, ENEMY_FIRE } = GAME_CONFIG;

  if (isBolt) {
    // An invader's bolt: a glowing amber orb with a fading tail behind it.
    // Bigger, rounder and a different colour from the player's thin red
    // shots, so it is never mistaken for one. Unlit + not tone-mapped so the
    // bloom pass picks it up at any distance.
    return (
      <group ref={meshRef}>
        <group ref={orbRef}>
        <mesh>
          <sphereGeometry args={[ENEMY_FIRE.boltRadius, 16, 12]} />
          <meshStandardMaterial
            color={ENEMY_FIRE.color}
            emissive={ENEMY_FIRE.emissive}
            emissiveIntensity={3}
            toneMapped={false}
          />
        </mesh>
        {/* Tail: a cone lying along the lane, tip pointing back up-range */}
        <mesh
          position={[0, 0, -ENEMY_FIRE.trailLength / 2]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <coneGeometry args={[ENEMY_FIRE.boltRadius * 0.8, ENEMY_FIRE.trailLength, 12, 1, true]} />
          <meshBasicMaterial
            color={ENEMY_FIRE.emissive}
            transparent
            opacity={0.38}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
        </group>
        {/* Where this bolt will cross the ship's plane */}
        <LandingRing
          launchZ={launchZ}
          color={ENEMY_FIRE.color}
          radius={ENEMY_FIRE.markerRadius}
          width={ENEMY_FIRE.markerWidth}
          glow={ENEMY_FIRE.markerGlow}
          boost={ENEMY_FIRE.markerBoost}
        />
      </group>
    );
  }

  return (
    <mesh ref={meshRef as React.RefObject<THREE.Mesh>}>
      <boxGeometry args={[BULLET_SIZE.x, BULLET_SIZE.y, BULLET_SIZE.z]} />
      <meshStandardMaterial
        color={COLORS.bullet}
        emissive={COLORS.bulletEmissive}
        emissiveIntensity={2.5}
        toneMapped={false}
      />
    </mesh>
  );
}
