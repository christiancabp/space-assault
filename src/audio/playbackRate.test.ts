import { describe, expect, it } from 'vitest';
import { sfxPlaybackRate } from './playbackRate';
import { GAME_CONFIG } from '../config/gameConfig';

const variance = GAME_CONFIG.AUDIO.pitchVariance;

describe('sfxPlaybackRate', () => {
  it('with no rate factor, spans the random pitch variance around 1', () => {
    expect(sfxPlaybackRate(0)).toBeCloseTo(1 - variance, 10);
    expect(sfxPlaybackRate(0.5)).toBe(1);
    expect(sfxPlaybackRate(1)).toBeCloseTo(1 + variance, 10);
  });

  it('a rate of 1 changes nothing', () => {
    for (const random of [0, 0.25, 0.5, 0.75, 1]) {
      expect(sfxPlaybackRate(random, 1)).toBe(sfxPlaybackRate(random));
    }
  });

  it('a rate factor multiplies the whole varied range', () => {
    // x8 streak: the kill explosion's ceiling
    expect(sfxPlaybackRate(0, 1.35)).toBeCloseTo((1 - variance) * 1.35, 10);
    expect(sfxPlaybackRate(0.5, 1.35)).toBeCloseTo(1.35, 10);
    expect(sfxPlaybackRate(1, 1.35)).toBeCloseTo((1 + variance) * 1.35, 10);
  });

  it('a higher rate is always a higher pitch for the same random draw', () => {
    for (const random of [0, 0.5, 1]) {
      expect(sfxPlaybackRate(random, 1.05)).toBeGreaterThan(sfxPlaybackRate(random, 1));
      expect(sfxPlaybackRate(random, 1.35)).toBeGreaterThan(sfxPlaybackRate(random, 1.05));
    }
  });
});
