/**
 * BoltLights - the amber light a landing ring casts on the ship
 *
 * As an invader's bolt closes in, the spot where it will cross the ship's
 * plane lights up, so a ship sitting in that lane is washed in the bolt's
 * colour: a second warning, on the ship itself, on top of the ring.
 *
 * PATTERN: a fixed pool of lights, always mounted.
 * three.js bakes the NUMBER of lights into every lit material's shader, so
 * adding or removing a light mid-game recompiles them all (a visible hitch).
 * These lights are therefore mounted once, for the life of the scene, and
 * simply sit at zero intensity until a bolt needs one. Each frame the bolts
 * nearest to arriving are handed a light each.
 */

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GAME_CONFIG } from '../config';
import { useBulletStore } from '../stores/bulletStore';
import { ringLightIntensity } from './landingRingPose';

const FIRE = GAME_CONFIG.ENEMY_FIRE;
const POOL = Array.from({ length: FIRE.markerLights }, (_, index) => index);

// The bolts nearest to arriving, refilled each frame (no per-frame allocation)
const nearest: Array<{ x: number; y: number; remaining: number }> = POOL.map(() => ({
  x: 0,
  y: 0,
  remaining: Infinity,
}));

export function BoltLights() {
  const lights = useRef<Array<THREE.PointLight | null>>([]);

  useFrame(() => {
    for (const slot of nearest) slot.remaining = Infinity;

    // Keep the pool-size closest bolts, closest first (a tiny insertion sort)
    for (const bullet of useBulletStore.getState().bullets) {
      if (bullet.ownerId === 'player') continue;
      const remaining = GAME_CONFIG.PLAYER_Z - bullet.position.z;
      if (remaining <= 0) continue;

      for (let i = 0; i < nearest.length; i++) {
        if (remaining >= nearest[i].remaining) continue;
        for (let j = nearest.length - 1; j > i; j--) {
          nearest[j].x = nearest[j - 1].x;
          nearest[j].y = nearest[j - 1].y;
          nearest[j].remaining = nearest[j - 1].remaining;
        }
        nearest[i].x = bullet.position.x;
        nearest[i].y = bullet.position.y;
        nearest[i].remaining = remaining;
        break;
      }
    }

    for (let i = 0; i < nearest.length; i++) {
      const light = lights.current[i];
      if (!light) continue;
      const slot = nearest[i];
      light.intensity = ringLightIntensity(
        slot.remaining,
        FIRE.markerLightRange,
        FIRE.markerLightIntensity
      );
      // On the ship's plane, in the bolt's lane, a little above so the top of
      // the hull (what the camera sees) catches it
      if (light.intensity > 0) light.position.set(slot.x, slot.y + 0.7, GAME_CONFIG.PLAYER_Z);
    }
  });

  return (
    <>
      {POOL.map((index) => (
        <pointLight
          key={index}
          ref={(light) => {
            lights.current[index] = light;
          }}
          color={FIRE.color}
          intensity={0}
          distance={FIRE.markerLightDistance}
          decay={2}
        />
      ))}
    </>
  );
}
