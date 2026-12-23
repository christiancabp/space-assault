/**
 * GameLoop - Central game loop coordinator
 *
 * Steps the game clock, then runs game systems (collision detection, etc.)
 * every frame. This is a "logic-only" component - renders nothing.
 *
 * PATTERN: Invisible coordinator component
 * - useFrame for per-frame execution
 * - Calls system functions in correct order
 * - Renders null (no visual output)
 *
 * ORDERING: registered at useFrame priority -1. R3F runs subscribers in
 * ascending priority, so this runs before every default-priority (0) entity
 * no matter what mounted first or re-subscribed after a Suspense - the clock
 * is always stepped before anything reads it. The priority must stay
 * NEGATIVE: R3F only hands rendering over to user code for priorities > 0
 * (`internal.priority` counts those; see @react-three/fiber's subscribe()).
 */

import { useFrame } from '@react-three/fiber';
import { checkCollisions } from '../systems/collisionSystem';
import { useGameStore } from '../stores/gameStore';
import { stepGameClock } from './gameClock';

// Before all default-priority useFrame callbacks; negative so R3F keeps rendering
const GAME_LOOP_PRIORITY = -1;

export function GameLoop() {
  useFrame((_, delta) => {
    // The one place game time moves: once per frame, before any entity, and
    // only while playing. Read the phase live (not from a render closure) so
    // the frame a pause lands on is already frozen. Mounted through 'paused'
    // too - see Game.tsx.
    if (!stepGameClock(useGameStore.getState().phase, delta)) return;

    // Run collision detection
    checkCollisions();

    // Future systems can be added here (e.g. updateAI()). Not sector or wave
    // completion: the sector director decides that, stepped from
    // EnemyManager through game/sectorRuntime.ts, and is the only spawner.
  }, GAME_LOOP_PRIORITY);

  // This component renders nothing
  return null;
}
