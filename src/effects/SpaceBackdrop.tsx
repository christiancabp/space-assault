/**
 * SpaceBackdrop - far scenery: a planet to fly past, a shooting star
 *
 * Gives the sense of travelling somewhere. One planet at a time is flown
 * toward and past: it appears small beside the point the ship is heading
 * for, then steadily grows and slides outward to the edge of view (never
 * across the middle, where invaders arrive). Now and then a shooting star crosses the
 * upper sky. No art assets: the planet is a sphere with a small banded
 * shader, the star a stretched quad with a fading tail. What appears, and
 * where, is decided in backdropPlan.ts (pure, unit-tested).
 *
 * PATTERN: a rig that follows the camera.
 * Everything here hangs off one group that copies the camera's position and
 * rotation each frame, so positions are simply "this far across the frame, at
 * this depth". That is also how truly distant things behave: they do not
 * shift when the camera drifts or shakes.
 *
 * The planet is drawn far behind everything (BACKDROP.planets.depth) and
 * squashed almost flat along the view direction, so however big it looks it
 * can never poke forward into the play field; its shading uses the sphere's
 * own normals, so it still looks round. Stars would otherwise be drawn across
 * its face (see planetMask.ts).
 *
 * Scenery runs on the wall clock (it keeps moving behind the pause menu,
 * like the stars). What is in the sky right now is the `sky` object in
 * backdropPlan.ts (module-level mutable state, reachable from the console).
 */

import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GAME_CONFIG } from '../config';
import {
  pickIn,
  planPlanetPass,
  planShootingStar,
  planetHasPassed,
  planetPose,
  planetSizeOnFrame,
  ringTrail,
  shootingStarDistance,
  shootingStarGlow,
  sky,
} from './backdropPlan';

import { planetMask } from './planetMask';

const B = GAME_CONFIG.BACKDROP;

// How flat the planet is squashed along the view direction (see header)
const PLANET_FLATTEN = 0.03;

// Scratch values for the per-frame maths (no allocation in the loop)
const heading = { x: 0, y: 0 };
const travelInView = new THREE.Vector3();
const inverseCamera = new THREE.Quaternion();
const bufferSize = new THREE.Vector2();

// People who ask their system for less motion get the calm sky: planets
// still drift (slowly), but no sudden streaks
const REDUCED_MOTION =
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const planetVertexShader = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vLocal;

  void main() {
    // The sphere's own normal, not the transformed one: the mesh is squashed
    // flat along the view direction, which would flatten its lighting too.
    // The rig faces the camera, so object space is already view-aligned.
    vNormal = normal;
    vLocal = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// A lit ball with soft cloud bands and a thin atmosphere on its edge. Kept
// dim (uBrightness) so it reads as far away and stays out of the bloom.
const planetFragmentShader = /* glsl */ `
  uniform vec3 uDay;
  uniform vec3 uBand;
  uniform vec3 uLightDir;
  uniform float uBands;
  uniform float uSeed;
  uniform float uSpin;
  uniform float uBrightness;
  uniform float uFade;
  varying vec3 vNormal;
  varying vec3 vLocal;

  void main() {
    vec3 normal = normalize(vNormal);

    // Slow spin: turn the surface about the planet's axis before patterning it
    float c = cos(uSpin);
    float s = sin(uSpin);
    vec2 turned = vec2(vLocal.x * c - vLocal.z * s, vLocal.x * s + vLocal.z * c);

    // Bands by latitude, wobbled so they are not ruler-straight
    float wobble = sin(turned.x * 3.1 + uSeed) * 0.08 + sin(turned.y * 4.3 + uSeed * 1.7) * 0.06;
    float stripe = 0.5 + 0.5 * sin((vLocal.y + wobble) * uBands + uSeed);
    vec3 surface = mix(uDay, uBand, smoothstep(0.25, 0.75, stripe));

    // One sun: a day side, a soft terminator, a night side that is nearly black
    float sun = clamp(dot(normal, normalize(uLightDir)), 0.0, 1.0);
    float lit = 0.05 + 0.95 * pow(sun, 0.85); // sun is clamped: pow() stays defined

    // Atmosphere: a faint glow on the limb (the viewer is along +z here)
    float limb = pow(1.0 - clamp(normal.z, 0.0, 1.0), 3.0);

    vec3 color = surface * lit * uBrightness + uDay * limb * 0.2 * (0.25 + sun);
    gl_FragColor = vec4(max(color, 0.0), clamp(uFade, 0.0, 1.0));
    #include <colorspace_fragment>
  }
`;

const streakVertexShader = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Bright at the head (uv.x = 1), fading down the tail, soft across its width
const streakFragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uGlow;
  varying vec2 vUv;

  void main() {
    // max(): at the quad's edges anti-aliasing can sample a hair outside it,
    // where vUv.x is slightly negative, and pow() of a negative is NaN. One
    // NaN pixel is enough for the bloom blur to turn the whole frame black.
    float along = pow(max(vUv.x, 0.0), 2.2);
    float across = 1.0 - smoothstep(0.0, 0.5, abs(vUv.y - 0.5));
    float strength = clamp(along * across * uGlow, 0.0, 8.0);
    if (strength < 0.004) discard;
    gl_FragColor = vec4(uColor * strength, 1.0);
    #include <colorspace_fragment>
  }
`;

export function SpaceBackdrop() {
  const rigRef = useRef<THREE.Group>(null);
  const planetRef = useRef<THREE.Group>(null);
  const planetMaterialRef = useRef<THREE.ShaderMaterial>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const ringMaterialRef = useRef<THREE.MeshBasicMaterial>(null);
  const streakRef = useRef<THREE.Mesh>(null);
  const streakMaterialRef = useRef<THREE.ShaderMaterial>(null);

  const planetUniforms = useMemo(
    () => ({
      uDay: { value: new THREE.Color(B.planets.palettes[0][0]) },
      uBand: { value: new THREE.Color(B.planets.palettes[0][1]) },
      // Sun up and to the left, a little toward the viewer (view space)
      uLightDir: { value: new THREE.Vector3(-0.55, 0.6, 0.58).normalize() },
      uBands: { value: 8 },
      uSeed: { value: 0 },
      uSpin: { value: 0 },
      uBrightness: { value: B.planets.brightness },
      uFade: { value: 0 },
    }),
    []
  );
  const streakUniforms = useMemo(
    () => ({
      uColor: { value: new THREE.Color(B.shootingStars.color) },
      uGlow: { value: 0 },
    }),
    []
  );

  useFrame(({ camera, size, gl }, delta) => {
    const rig = rigRef.current;
    if (!rig) return;

    // A long frame (tab in the background) must not skip a whole planet
    sky.clock += Math.min(delta, 0.25);

    // Follow the camera: children are placed in "frame" coordinates
    rig.position.copy(camera.position);
    rig.quaternion.copy(camera.quaternion);

    const fov = (camera as THREE.PerspectiveCamera).fov ?? GAME_CONFIG.CAMERA.fov;
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(fov) / 2);
    const aspect = size.width / Math.max(size.height, 1);
    // Frame size at the shooting stars' depth
    const halfHeight = tanHalfFov * B.depth;
    const halfWidth = halfHeight * aspect;

    // Where the ship is heading, as a point in the frame: the direction of
    // travel (world -z) seen from this camera. In play the camera looks down
    // at the ship, so this point sits above the middle of the screen.
    travelInView.set(0, 0, -1).applyQuaternion(inverseCamera.copy(camera.quaternion).invert());
    if (travelInView.z < -0.2) {
      heading.x = THREE.MathUtils.clamp(
        travelInView.x / -travelInView.z / (tanHalfFov * aspect),
        -0.6,
        0.6
      );
      heading.y = THREE.MathUtils.clamp(travelInView.y / -travelInView.z / tanHalfFov, -0.6, 0.7);
    } else {
      heading.x = 0;
      heading.y = 0.4;
    }

    // ---- Planet -----------------------------------------------------------
    const planet = planetRef.current;
    const planetMaterial = planetMaterialRef.current;
    if (planet && planetMaterial) {
      if (!sky.planet && sky.clock >= sky.nextPlanetAt) {
        const pass = planPlanetPass(Math.random);
        sky.planet = { pass, startedAt: sky.clock, discLeftAt: null };
        (planetMaterial.uniforms.uDay.value as THREE.Color).set(pass.palette[0]);
        (planetMaterial.uniforms.uBand.value as THREE.Color).set(pass.palette[1]);
        planetMaterial.uniforms.uBands.value = pass.bands;
        planetMaterial.uniforms.uSeed.value = pass.seed;
        if (ringRef.current && ringMaterialRef.current) {
          ringRef.current.visible = pass.ringed;
          ringRef.current.rotation.set(pass.tilt, 0, pass.side * 0.35);
          ringMaterialRef.current.color.set(pass.palette[1]);
        }
      }

      if (sky.planet) {
        const { pass, startedAt } = sky.planet;
        const pose = planetPose(pass, sky.clock - startedAt);
        // The disc leaves first; a ring is still in view then, and thins out
        // over a few seconds instead of blinking out with it
        const discGone = planetHasPassed(pose, heading, aspect);
        if (discGone && sky.planet.discLeftAt === null) sky.planet.discLeftAt = sky.clock;
        const ring =
          sky.planet.discLeftAt === null ? 1 : ringTrail(sky.clock - sky.planet.discLeftAt);
        if (discGone && (!pass.ringed || ring <= 0 || pose.fade <= 0)) {
          sky.planet = null;
          sky.nextPlanetAt = sky.clock + pickIn(B.planets.gapSeconds, Math.random);
          planet.visible = false;
          planetMask.value.z = 0;
        } else {
          // Frame size at the planet's own (much greater) depth
          const depth = B.planets.depth;
          const frameHalfHeight = tanHalfFov * depth;
          const frameHalfWidth = frameHalfHeight * aspect;
          // Smaller on a narrow (portrait) frame, where a disc sized by the
          // height would fill the width - the same rule planetHasPassed uses
          const seenRadius = pose.radius * planetSizeOnFrame(aspect);
          const frameX = heading.x + pose.x;
          const frameY = heading.y + pose.y;

          planet.position.set(frameX * frameHalfWidth, frameY * frameHalfHeight, -depth);
          planet.scale.setScalar(seenRadius * frameHalfHeight);
          planet.visible = true;
          planetMaterial.uniforms.uSpin.value += delta * 0.012; // a slow spin
          planetMaterial.uniforms.uFade.value = pose.fade;
          if (ringMaterialRef.current) ringMaterialRef.current.opacity = 0.3 * pose.fade * ring;

          // Tell the star field where the disc is (in pixels), so no star is
          // drawn across it. Not while it is still mostly faded out.
          gl.getDrawingBufferSize(bufferSize);
          planetMask.value.set(
            (frameX * 0.5 + 0.5) * bufferSize.x,
            (frameY * 0.5 + 0.5) * bufferSize.y,
            pose.fade > 0.5 ? seenRadius * bufferSize.y * 0.5 * 0.99 : 0
          );
        }
      } else {
        planet.visible = false;
        planetMask.value.z = 0;
      }
    }

    // ---- Shooting star ----------------------------------------------------
    const streak = streakRef.current;
    const streakMaterial = streakMaterialRef.current;
    if (streak && streakMaterial) {
      if (!REDUCED_MOTION && !sky.star && sky.clock >= sky.nextStarAt) {
        sky.star = { plan: planShootingStar(Math.random), startedAt: sky.clock };
      }

      if (sky.star) {
        const { plan, startedAt } = sky.star;
        const t = (sky.clock - startedAt) / plan.seconds;
        if (t >= 1) {
          sky.star = null;
          sky.nextStarAt = sky.clock + pickIn(B.shootingStars.everySeconds, Math.random);
          streak.visible = false;
        } else {
          const travelled = shootingStarDistance(plan, t) * halfHeight;
          const length = plan.length * halfHeight;
          const headX = plan.x0 * halfWidth + plan.dirX * travelled;
          const headY = plan.y0 * halfHeight + plan.dirY * travelled;
          // The quad's centre sits half a length behind the head
          streak.position.set(
            headX - plan.dirX * length * 0.5,
            headY - plan.dirY * length * 0.5,
            -B.depth * 0.92
          );
          streak.rotation.z = Math.atan2(plan.dirY, plan.dirX);
          streak.scale.set(length, B.shootingStars.width, 1);
          streakMaterial.uniforms.uGlow.value = shootingStarGlow(t) * B.shootingStars.brightness;
          streak.visible = true;
        }
      } else {
        streak.visible = false;
      }
    }
  });

  return (
    <group ref={rigRef}>
      {/* The planet (unit sphere, scaled per pass) and its optional ring,
          squashed flat along the view so it stays behind everything */}
      <group ref={planetRef} visible={false}>
        <group scale={[1, 1, PLANET_FLATTEN]}>
          {/* Transparent only so it can fade in; drawn before its ring */}
          <mesh renderOrder={0}>
            <sphereGeometry args={[1, 64, 40]} />
            <shaderMaterial
              ref={planetMaterialRef}
              vertexShader={planetVertexShader}
              fragmentShader={planetFragmentShader}
              uniforms={planetUniforms}
              transparent
            />
          </mesh>
          <mesh ref={ringRef} visible={false} renderOrder={1}>
            <ringGeometry args={[1.4, 2.15, 96]} />
            <meshBasicMaterial
              ref={ringMaterialRef}
              transparent
              opacity={0.3}
              side={THREE.DoubleSide}
              depthWrite={false}
              fog={false}
            />
          </mesh>
        </group>
      </group>

      {/* The shooting star: a unit quad stretched along its path */}
      <mesh ref={streakRef} visible={false}>
        <planeGeometry args={[1, 1]} />
        <shaderMaterial
          ref={streakMaterialRef}
          vertexShader={streakVertexShader}
          fragmentShader={streakFragmentShader}
          uniforms={streakUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}
