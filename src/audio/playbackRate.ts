/**
 * SFX playback rate - the pitch arithmetic behind soundManager.playSfx
 *
 * Pure (no Web Audio, no stores) so it can be unit-tested: soundManager only
 * runs in a browser and every other suite mocks it.
 */

import { GAME_CONFIG } from '../config/gameConfig';

const { AUDIO } = GAME_CONFIG;

/**
 * Playback rate for one SFX shot: `random` (0..1, Math.random() in the game)
 * picks a point in the +/- pitchVariance band around 1, and `rate` scales the
 * result (1 = as recorded; kill explosions pass the streak's pitch factor).
 */
export function sfxPlaybackRate(random: number, rate = 1): number {
  return (1 + (random * 2 - 1) * AUDIO.pitchVariance) * rate;
}
