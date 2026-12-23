/**
 * useKeyboard - Keyboard input tracking hook
 *
 * Tracks which keys are currently pressed using a Set for O(1) lookups.
 * Returns a ref to the Set so it can be read in useFrame without re-renders.
 *
 * PATTERN: Input state via ref
 * - Event listeners update a Set (not React state)
 * - useFrame reads the Set directly (no re-renders)
 * - Multiple keys can be pressed simultaneously
 *
 * The owner (Player) stays mounted while the game is paused, so this hook is
 * phase-aware: it only swallows Space/arrows during play (the pause screen's
 * sliders and buttons need them), and it drops every held key the moment
 * play stops so nothing is stuck down on resume. The rules themselves are the
 * pure functions below the hook (unit tested).
 *
 * Usage in components:
 * ```
 * const keys = useKeyboard();
 *
 * useFrame(() => {
 *   if (keys.current.has('KeyW')) {
 *     // Move up
 *   }
 * });
 * ```
 */

import { useEffect, useRef } from 'react';
import { useGameStore } from '../stores/gameStore';
import type { GamePhase } from '../types/game.types';

// Common key codes for reference:
// KeyW, KeyA, KeyS, KeyD - WASD keys
// ArrowUp, ArrowDown, ArrowLeft, ArrowRight - Arrow keys
// Space - Spacebar
// Escape - Escape key

export function useKeyboard() {
  // Set of currently pressed key codes
  const keysPressed = useRef<Set<string>>(new Set());

  useEffect(() => {
    // Add key to set on keydown
    const handleKeyDown = (event: KeyboardEvent) => {
      recordKeyDown(keysPressed.current, event.code, event.metaKey);

      if (shouldSwallowKey(event.code, useGameStore.getState().phase)) {
        event.preventDefault();
      }
    };

    // Remove key from set on keyup
    const handleKeyUp = (event: KeyboardEvent) => {
      recordKeyUp(keysPressed.current, event.code);
    };

    // Clear all keys when window loses focus (prevents stuck keys)
    const handleBlur = () => {
      keysPressed.current.clear();
    };

    // Drop held keys when a run ends (game over, quit to menu) so nothing
    // carries into the next one. NOT on pause: the listeners above keep
    // tracking keyup while paused, so the set stays truthful, and a key the
    // player is still holding (fire, a direction) should keep working on
    // resume without being pressed again. Player ignores those held keys for
    // double-tap purposes on its first frame back.
    const unsubscribePhase = useGameStore.subscribe((state, prevState) => {
      const wasInRun = prevState.phase === 'playing' || prevState.phase === 'paused';
      const stillInRun = state.phase === 'playing' || state.phase === 'paused';
      if (wasInRun && !stillInRun) {
        keysPressed.current.clear();
      }
    });

    // Register event listeners
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);

    // Cleanup on unmount
    return () => {
      unsubscribePhase();
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, []);

  return keysPressed;
}

/**
 * Prevent default for game keys (avoid page scrolling with arrows) - but only
 * during play. While paused these keys belong to the pause screen: arrows
 * move the volume sliders, Space presses a button.
 */
export function shouldSwallowKey(code: string, phase: GamePhase): boolean {
  return (
    phase === 'playing' &&
    (code === 'Space' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight')
  );
}

/**
 * Note a keydown in the pressed set - unless Cmd is held. macOS sends no keyup
 * for a key released while Cmd is down, so the letter of a shortcut (Cmd+A on
 * the pause screen) would otherwise stay "held" and fly the ship into a wall.
 */
export function recordKeyDown(keys: Set<string>, code: string, metaKey: boolean): void {
  if (metaKey) return;
  keys.add(code);
}

/**
 * Note a keyup. Cmd coming up drops everything: a key that went down before
 * Cmd and was released during it never got its own keyup.
 */
export function recordKeyUp(keys: Set<string>, code: string): void {
  if (code === 'MetaLeft' || code === 'MetaRight') {
    keys.clear();
    return;
  }
  keys.delete(code);
}

/**
 * Helper to check if any movement key is pressed
 */
export function isMovementKey(code: string): boolean {
  return (
    code === 'KeyW' ||
    code === 'KeyA' ||
    code === 'KeyS' ||
    code === 'KeyD' ||
    code === 'ArrowUp' ||
    code === 'ArrowDown' ||
    code === 'ArrowLeft' ||
    code === 'ArrowRight'
  );
}
