/**
 * LandingRing - marks where something flying down a lane will cross the
 * ship's plane.
 *
 * From behind the ship, depth is hard to judge: an object can look "about
 * there" for a long time. The ring sits on the ship's own plane, in the
 * object's lane, so the player can see at a glance which lane to leave. It
 * starts faint and wide and firms up as the object closes in.
 *
 * It is drawn as a thin bright line with a soft glow either side (one shader
 * on a flat square; the line is brighter than 1 so the bloom pass lifts it).
 * The light it casts on the ship is separate: see BoltLights.tsx.
 *
 * USAGE: render it as a CHILD of the moving object's group. It reads the
 * parent's z every frame and places itself on the plane, so the parent only
 * has to move along z and must not be scaled or rotated (put anything that
 * pulses or spins in a sibling group). Used by invader bolts (Bullet.tsx);
 * works for anything that keeps its lane, e.g. a diving invader.
 */

import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GAME_CONFIG } from '../config';
import { landingRingPose } from './landingRingPose';

interface LandingRingProps {
  /** The parent's z when it set off (sets how the ring ramps up) */
  launchZ: number;
  color: string;
  /** Radius of the ring's line, in world units */
  radius: number;
  /** Thickness of the bright line */
  width: number;
  /** How far the soft glow spreads either side of the line */
  glow: number;
  /** Brightness of the line (above 1 blooms) */
  boost: number;
}

const ringVertexShader = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ringFragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uExtent;  // half the square's size, in world units
  uniform float uRadius;
  uniform float uWidth;
  uniform float uGlow;
  uniform float uBoost;
  varying vec2 vUv;

  void main() {
    // Distance of this pixel from the ring's line, in world units
    float fromCentre = length(vUv - 0.5) * 2.0 * uExtent;
    float fromLine = abs(fromCentre - uRadius);

    // A crisp thin line, plus a glow that falls off smoothly either side
    float line = 1.0 - smoothstep(uWidth * 0.5, uWidth * 0.5 + 0.03, fromLine);
    float halo = exp(-(fromLine * fromLine) / (uGlow * uGlow * 0.28));
    float strength = clamp(line * uBoost + halo * 0.55, 0.0, 8.0);
    if (strength < 0.004) discard;

    gl_FragColor = vec4(uColor * strength, uOpacity);
    #include <colorspace_fragment>
  }
`;

export function LandingRing({ launchZ, color, radius, width, glow, boost }: LandingRingProps) {
  const meshRef = useRef<THREE.Mesh>(null);
  const materialRef = useRef<THREE.ShaderMaterial>(null);

  // The square has to hold the ring plus its glow on every side
  const extent = radius + glow * 2.2;
  const uniforms = useMemo(
    () => ({
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: 0.25 },
      uExtent: { value: extent },
      uRadius: { value: radius },
      uWidth: { value: width },
      uGlow: { value: glow },
      uBoost: { value: boost },
    }),
    [color, extent, radius, width, glow, boost]
  );

  useFrame(() => {
    const mesh = meshRef.current;
    const material = materialRef.current;
    if (!mesh || !material || !mesh.parent) return;

    const pose = landingRingPose(mesh.parent.position.z, launchZ, GAME_CONFIG.PLAYER_Z);
    mesh.position.z = pose.offsetZ;
    mesh.scale.setScalar(pose.scale);
    mesh.visible = pose.visible;
    material.uniforms.uOpacity.value = pose.opacity;
  });

  return (
    // Starts on the plane (not on the object) so it is right on its first frame
    <mesh ref={meshRef} position={[0, 0, GAME_CONFIG.PLAYER_Z - launchZ]}>
      <planeGeometry args={[extent * 2, extent * 2]} />
      <shaderMaterial
        ref={materialRef}
        vertexShader={ringVertexShader}
        fragmentShader={ringFragmentShader}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        side={THREE.DoubleSide}
        toneMapped={false}
      />
    </mesh>
  );
}
