/**
 * PauseScreen - Pause overlay
 *
 * Displays when game is paused (Escape key).
 * Allows resuming or returning to main menu.
 */

import { useCallback, useEffect } from 'react';
import { useGameStore } from '../stores/gameStore';
import { resetRun } from '../game/resetRun';
import { AudioSettings } from './AudioSettings';

export function PauseScreen() {
  const resumeGame = useGameStore((state) => state.resumeGame);
  const resetGame = useGameStore((state) => state.resetGame);

  // Handle resume
  const handleResume = useCallback(() => {
    resumeGame();
  }, [resumeGame]);

  // Handle quit to menu
  const handleQuit = useCallback(() => {
    resetRun();
    resetGame();
  }, [resetGame]);

  // Listen for Enter to resume
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Enter') {
        event.preventDefault();
        handleResume();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleResume]);

  return (
    <div className="menu-overlay pause-screen">
      <h1>PAUSED</h1>

      <p className="start-hint">Press ENTER to resume</p>

      <AudioSettings />

      <div className="pause-buttons">
        <button onClick={handleResume}>RESUME</button>
        <button onClick={handleQuit} className="secondary">QUIT TO MENU</button>
      </div>
    </div>
  );
}
