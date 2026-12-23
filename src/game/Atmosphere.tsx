/**
 * Atmosphere - the look of the space around the fight, one per sector
 *
 * Owns everything that gives a sector its mood: the nebula backdrop, the fog
 * and background colour, and the two coloured lights. When the sector changes
 * (runStore, once per sector) the current look fades toward the next one over
 * a couple of seconds. The key light, ambient light and environment map stay
 * in Scene: they light the ship the same everywhere.
 *
 * No new art: every look is the one nebula texture with its hue rotated and
 * tinted in a small shader (see GAME_CONFIG.ATMOSPHERE.looks). The same
 * shader slides the texture slowly, so the backdrop drifts past.
 *
 * PATTERN: useFrame + refs, no re-renders. The fade state is module-level
 * mutable values advanced each frame; the React tree only re-renders once per
 * sector. Pure helpers (which look, fade step, hue turn) are in atmosphereLook.ts.
 */

import { Suspense, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useTexture } from '@react-three/drei';
import * as THREE from 'three';
import { GAME_CONFIG } from '../config';
import { useRunStore } from '../stores/runStore';
import { fadeStep, lookForSector, shortestHueTurn } from './atmosphereLook';

const FIRST = GAME_CONFIG.ATMOSPHERE.looks[0];

// The nebula texture tiles twice across the backdrop
const NEBULA_REPEAT = new THREE.Vector2(2, 1);

const nebulaVertexShader = /* glsl */ `
  uniform vec2 uRepeat;
  uniform vec2 uOffset;
  varying vec2 vUv;

  void main() {
    vUv = uv * uRepeat + uOffset;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// texture * tint, as a plain basic material would do, with one addition: the
// texture's hue is rotated first (about the grey axis), which turns the teal
// clouds violet, ember, green... With uHue = 0 this is the original backdrop.
const nebulaFragmentShader = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uTint;
  uniform float uHue;
  varying vec2 vUv;

  vec3 rotateHue(vec3 color, float angle) {
    const vec3 grey = vec3(0.57735);
    float c = cos(angle);
    float s = sin(angle);
    return color * c + cross(grey, color) * s + grey * dot(grey, color) * (1.0 - c);
  }

  void main() {
    vec3 color = rotateHue(texture2D(uMap, vUv).rgb, uHue);
    gl_FragColor = vec4(max(color, 0.0) * uTint, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Where the fade is right now. Module-level mutable state advanced each frame
 * (the same pattern as gameClock / touchInput): the driver below eases it
 * toward the sector's look, and the nebula reads it. Starts on the first look.
 */
const live = {
  hueDeg: FIRST.nebulaHueDeg as number,
  tint: new THREE.Color(FIRST.nebulaTint),
  fog: new THREE.Color(FIRST.fog),
  rim: new THREE.Color(FIRST.rim),
  accent: new THREE.Color(FIRST.accent),
};

/**
 * Nebula - distant space backdrop
 *
 * A large plane past the fog distance (its shader ignores fog, so it stays
 * visible), tinted dark so gameplay elements keep contrast.
 * Texture: CC0 seamless nebula (see public/textures/ATTRIBUTION.md).
 */
function Nebula() {
  // Configure tiling in the onLoad callback (runs post-load, outside render)
  const texture = useTexture(`${import.meta.env.BASE_URL}textures/nebula.webp`, (t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
  });

  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(
    () => ({
      uMap: { value: texture },
      uRepeat: { value: NEBULA_REPEAT },
      uOffset: { value: new THREE.Vector2(0, 0) },
      uTint: { value: new THREE.Color(FIRST.nebulaTint) },
      uHue: { value: THREE.MathUtils.degToRad(FIRST.nebulaHueDeg) },
    }),
    [texture]
  );

  // Follow the fading look, and slide slowly so space feels travelled through
  useFrame((_, delta) => {
    const material = materialRef.current;
    if (!material) return;
    (material.uniforms.uTint.value as THREE.Color).copy(live.tint);
    material.uniforms.uHue.value = THREE.MathUtils.degToRad(live.hueDeg);

    // The texture tiles, so the offset just wraps (and a long frame, e.g. a
    // tab coming back, cannot push it anywhere odd)
    const { nebulaDrift } = GAME_CONFIG.ATMOSPHERE;
    const offset = material.uniforms.uOffset.value as THREE.Vector2;
    offset.x = (offset.x + nebulaDrift.x * delta) % 1;
    offset.y = (offset.y + nebulaDrift.y * delta) % 1;
  });

  return (
    // Oversized and shifted down so the plane edge stays outside the
    // downward-pitched camera frustum at any window aspect ratio
    <mesh position={[0, -20, -100]} renderOrder={-1}>
      <planeGeometry args={[420, 260]} />
      <shaderMaterial
        ref={materialRef}
        vertexShader={nebulaVertexShader}
        fragmentShader={nebulaFragmentShader}
        uniforms={uniforms}
        depthWrite={false}
      />
    </mesh>
  );
}

export function Atmosphere() {
  // Changes once per sector; back to 1 when a run is reset (menu included)
  const sector = useRunStore((state) => state.sector);
  const target = lookForSector(sector);

  // The look being faded toward, as colours (rebuilt once per sector)
  const goal = useMemo(
    () => ({
      hueDeg: target.nebulaHueDeg,
      tint: new THREE.Color(target.nebulaTint),
      fog: new THREE.Color(target.fog),
      rim: new THREE.Color(target.rim),
      accent: new THREE.Color(target.accent),
    }),
    [target]
  );

  const fogRef = useRef<THREE.Fog>(null);
  const backgroundRef = useRef<THREE.Color>(null);
  const rimRef = useRef<THREE.DirectionalLight>(null);
  const accentRef = useRef<THREE.DirectionalLight>(null);

  useFrame((_, delta) => {
    // Wall-clock delta on purpose: this is scenery, so it keeps easing while
    // the game is paused, like the stars do
    const step = fadeStep(GAME_CONFIG.ATMOSPHERE.fadeRate, delta);
    if (step > 0) {
      live.hueDeg += shortestHueTurn(live.hueDeg, goal.hueDeg) * step;
      live.tint.lerp(goal.tint, step);
      live.fog.lerp(goal.fog, step);
      live.rim.lerp(goal.rim, step);
      live.accent.lerp(goal.accent, step);
    }

    fogRef.current?.color.copy(live.fog);
    backgroundRef.current?.copy(live.fog);
    rimRef.current?.color.copy(live.rim);
    accentRef.current?.color.copy(live.accent);
  });

  return (
    <>
      {/* Rim light from behind - the sector's glow on the ship's edges */}
      <directionalLight ref={rimRef} position={[-5, 5, 25]} intensity={0.6} color={FIRST.rim} />

      {/* Accent light from the side - adds depth */}
      <directionalLight ref={accentRef} position={[-15, 10, 0]} intensity={0.4} color={FIRST.accent} />

      {/* Background colour - deep space (also the fallback while the nebula loads) */}
      <color ref={backgroundRef} attach="background" args={[FIRST.fog]} />

      {/* Nebula backdrop behind all gameplay */}
      <Suspense fallback={null}>
        <Nebula />
      </Suspense>

      {/* Fog for depth - objects fade into the dark at distance */}
      <fog ref={fogRef} attach="fog" args={[FIRST.fog, 30, 80]} />
    </>
  );
}
