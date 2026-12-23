/**
 * GameOverScreen - Game over display
 *
 * Shows final score, the run's kills, best streak and sector reached, and
 * restart button.
 * Red-tinted title for game over emphasis.
 *
 * PATTERN: Overlay menu component
 * - Rendered when game phase is 'gameOver'
 * - Can restart or return to menu
 */

import { useCallback, useEffect } from 'react';
import { useGameStore } from '../stores/gameStore';
import { useAiPilotStore } from '../stores/aiPilotStore';
import { useRunStore } from '../stores/runStore';
import { resetRun } from '../game/resetRun';

export function GameOverScreen() {
  const score = useGameStore((state) => state.score);
  const kills = useGameStore((state) => state.kills);
  const escapes = useGameStore((state) => state.escapes);
  const bestStreak = useGameStore((state) => state.bestStreak);
  // The sector the run ended in (during a breather: the one just cleared)
  const sector = useRunStore((state) => state.sector);
  const aiRequests = useAiPilotStore((state) => state.requests);
  const aiDecisions = useAiPilotStore((state) => state.decisions);
  const aiEngagedMs = useAiPilotStore((state) => state.engagedMs);
  const startGame = useGameStore((state) => state.startGame);
  const resetGame = useGameStore((state) => state.resetGame);

  // Format score with leading zeros
  const formattedScore = score.toString().padStart(6, '0');

  // AI pilot session stats (shown only if the pilot actually ran this game).
  // Kills and escapes are the run's real counters, not derived from the scores.
  const engagedSec = aiEngagedMs / 1000;
  const decisionsPerSec = engagedSec > 0 ? aiDecisions / engagedSec : 0;
  const requestsPerSec = engagedSec > 0 ? aiRequests / engagedSec : 0;
  const killRate =
    kills + escapes > 0 ? Math.round((kills / (kills + escapes)) * 100) : 0;

  // Play again - clear state and restart
  const handlePlayAgain = useCallback(() => {
    resetRun();
    startGame();
  }, [startGame]);

  // Listen for Enter key to play again
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Enter') {
        event.preventDefault();
        handlePlayAgain();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handlePlayAgain]);

  // Return to menu
  const handleMenu = useCallback(() => {
    resetRun();
    resetGame();
  }, [resetGame]);

  return (
    <div className="menu-overlay game-over">
      <h1>GAME OVER</h1>

      <p className="final-score">FINAL SCORE: {formattedScore}</p>

      {/* Every run: invaders shot down (the counter, whatever they paid), the
          longest streak and how far the run got */}
      <dl className="run-stats">
        <div className="run-stat">
          <dt>Kills</dt>
          <dd>{kills}</dd>
        </div>
        <div className="run-stat">
          <dt>Best streak</dt>
          <dd>{bestStreak}</dd>
        </div>
        <div className="run-stat">
          <dt>Sector reached</dt>
          <dd>{sector}</dd>
        </div>
      </dl>

      {aiRequests > 0 && (
        <div className="ai-stats">
          <h2>AI PILOT — SESSION STATS</h2>
          <div className="ai-stat-row">
            <span>Kills vs escapes</span>
            <span>
              {kills} / {escapes}
            </span>
          </div>
          <div className="ai-stat-row">
            <span>Kill rate</span>
            <span>{killRate}%</span>
          </div>
          <div className="ai-stat-row">
            <span>Decisions / sec</span>
            <span>{decisionsPerSec.toFixed(1)}</span>
          </div>
          <div className="ai-stat-row">
            <span>Requests / sec</span>
            <span>{requestsPerSec.toFixed(1)}</span>
          </div>
          <div className="ai-stat-row">
            <span>Total decisions</span>
            <span>{aiDecisions}</span>
          </div>
          <div className="ai-stat-row">
            <span>Time engaged</span>
            <span>{engagedSec.toFixed(0)}s</span>
          </div>
        </div>
      )}

      <p className="start-hint">Press ENTER to play again</p>
      <button onClick={handlePlayAgain}>PLAY AGAIN</button>

      <button
        onClick={handleMenu}
        style={{ marginTop: '1rem', opacity: 0.7 }}
      >
        MAIN MENU
      </button>
    </div>
  );
}
