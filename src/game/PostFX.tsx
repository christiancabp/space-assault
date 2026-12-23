/**
 * PostFX - Post-processing pipeline
 *
 * One pass with three effects, in this order:
 * - Bloom: anything brighter than the luminance threshold (engine flames,
 *   shots, bolts, explosion cores, bright stars) gets a neon glow
 * - Chromatic aberration: a faint colour fringe, at the screen edges only
 * - Vignette: darker corners, so the eye stays on the middle of the field
 * All values tunable in GAME_CONFIG (BLOOM, CHROMATIC_ABERRATION, VIGNETTE).
 *
 * NOTE: EffectComposer takes over the render loop; keep this as the
 * last child of the Canvas.
 */

import { useMemo } from 'react';
import { Vector2 } from 'three';
import { EffectComposer, Bloom, ChromaticAberration, Vignette } from '@react-three/postprocessing';
import { GAME_CONFIG } from '../config';

export function PostFX() {
  const { intensity, luminanceThreshold, luminanceSmoothing, mipmapBlur } =
    GAME_CONFIG.BLOOM;
  const { VIGNETTE, CHROMATIC_ABERRATION } = GAME_CONFIG;

  // One stable vector: a new one each render would rebuild the effect
  const fringe = useMemo(
    () => new Vector2(CHROMATIC_ABERRATION.offset, CHROMATIC_ABERRATION.offset),
    [CHROMATIC_ABERRATION.offset]
  );

  return (
    <EffectComposer>
      <Bloom
        intensity={intensity}
        luminanceThreshold={luminanceThreshold}
        luminanceSmoothing={luminanceSmoothing}
        mipmapBlur={mipmapBlur}
      />
      <ChromaticAberration
        offset={fringe}
        radialModulation
        modulationOffset={CHROMATIC_ABERRATION.modulationOffset}
      />
      <Vignette offset={VIGNETTE.offset} darkness={VIGNETTE.darkness} />
    </EffectComposer>
  );
}
