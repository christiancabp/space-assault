/**
 * Scene - 3D scene setup (lighting, environment)
 *
 * Sets up the basic scene elements that persist throughout the game.
 * Space-themed lighting with environment reflections for ship materials.
 *
 * PATTERN: Scene configuration component
 * - Contains camera target, lights, and environment
 * - Separated from Game.tsx for cleaner organization
 */

import { useRef, useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import {
  Environment,
  // OrbitControls
} from '@react-three/drei';
import * as THREE from 'three';
import { GAME_CONFIG } from '../config';
import { ExplosionManager } from '../effects/ExplosionManager';
import { ScoreFloaterManager } from '../effects/ScoreFloaterManager';
import { Atmosphere } from './Atmosphere';
import { SpaceBackdrop } from '../effects/SpaceBackdrop';
import { BoltLights } from '../effects/BoltLights';

export function Scene() {
  const { camera } = useThree();
  const targetRef = useRef(new THREE.Vector3());

  // Point camera at the look-at target on mount
  useEffect(() => {
    const { lookAt } = GAME_CONFIG.CAMERA;
    targetRef.current.set(lookAt.x, lookAt.y, lookAt.z);
    camera.lookAt(targetRef.current);
  }, [camera]);

  return (
    <>
      {/* Environment for realistic reflections on ship materials.
          Same file as drei's "night" preset, self-hosted (no CDN fetch);
          CC0 via Poly Haven — see public/hdri/ATTRIBUTION.md */}
      <Environment
        files={`${import.meta.env.BASE_URL}hdri/night.hdr`}
        environmentIntensity={GAME_CONFIG.LIGHTING.environmentIntensity}
      />

      {/* Ambient light - soft overall illumination */}
      <ambientLight intensity={GAME_CONFIG.LIGHTING.ambientIntensity} />

      {/* Main directional light - simulates distant star */}
      <directionalLight
        position={[5, 15, -20]}
        intensity={GAME_CONFIG.LIGHTING.keyIntensity}
        color="#ffffff"
      />

      {/* Warm accent from opposite side */}
      <pointLight
        position={[20, 5, -10]}
        intensity={15}
        color="#ff9944"
        distance={50}
        decay={2}
      />

      {/* The sector's look: nebula, fog + background colour, and the two
          coloured lights. Fades to a new look each sector (see Atmosphere). */}
      <Atmosphere />

      {/* Far scenery: a planet drifting past, the odd shooting star */}
      <SpaceBackdrop />

      {/* The light a bolt's landing ring casts on the ship. Always mounted,
          at zero until needed: see the note in BoltLights on light counts. */}
      <BoltLights />

      {/* Explosion particle bursts */}
      <ExplosionManager />

      {/* "+100" score floaters at kill positions */}
      <ScoreFloaterManager />
      
      {/* OrbitControls for development - can be removed in production */}
      {/* <OrbitControls /> */}
    </>
  );
}
