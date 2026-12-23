/**
 * Class name for a score floater's text - kept out of ScoreFloaterManager.tsx
 * so the variant-to-CSS mapping can be unit-tested without a DOM.
 */

import type { ScoreFloaterVariant } from '../types/game.types';

/** `score-floater`, plus the variant (e.g. `intercept`) index.css styles. */
export function floaterClassName(variant?: ScoreFloaterVariant): string {
  return variant ? `score-floater ${variant}` : 'score-floater';
}
