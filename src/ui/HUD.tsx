/**
 * HUD - Heads-Up Display
 *
 * Shows score, lives, the current sector, and the AI pilot controls during
 * gameplay.
 * - Score value pops (scale + glow) each time it changes: re-keying the
 *   span by score restarts its CSS animation
 * - Streak badge next to the score from x2 up (multiplier + streak count),
 *   replaced by a brief STREAK LOST notice when such a streak is broken;
 *   isolated in StreakBadge so its state stays out of the rest of the HUD
 * - Lives readout pulses red on the last life
 * - Current sector on the ENEMY row (runStore; changes once per sector). On
 *   the /ai-pilot route below about 760px wide the centred AI toggle reaches
 *   that row, so there the sector moves under LIVES instead, shortened to
 *   "SEC n" under 380px (index.css)
 * - AI pilot: a toggle button plus a live readout of Jev's latest typed
 *   judgment ("watch it think"), isolated in AiReadout so only that small row
 *   re-renders at decision cadence
 *
 * PATTERN: HTML overlay over Canvas
 * - Uses CSS positioning (defined in index.css)
 * - Subscribes to specific store slices to minimize re-renders
 */

import { useEffect, useState } from 'react';
import { useGameStore } from '../stores/gameStore';
import { useAiPilotStore } from '../stores/aiPilotStore';
import { useRunStore } from '../stores/runStore';
import { MiniMap } from './MiniMap';
import { AiStats } from './AiStats';
import { AI_PILOT_UNLOCKED } from '../ai/featureFlag';
import { GAME_CONFIG } from '../config';
import { hasStreakBadge } from '../systems/scoring';

const { streakLostMs } = GAME_CONFIG.SCORING;

/**
 * Multiplier badge / STREAK LOST notice, in one slot beside the score.
 * Subscribes to multiplier + streak + the broken-streak count only, so it
 * re-renders per kill or break (never per frame) and the lost-notice timer
 * lives here, not in HUD.
 */
function StreakBadge() {
  const multiplier = useGameStore((state) => state.multiplier);
  const streak = useGameStore((state) => state.streak);
  // Broken x2+ streaks, counted by the store. Not inferred from the multiplier
  // falling between two renders: a streak that reaches x2 and breaks in the
  // same frame never renders at x2, yet it was paid and lost.
  const streakBreaks = useGameStore((state) => state.streakBreaks);
  // The notice is up while the store's count is ahead of the dismissed one.
  // The HUD mounts fresh for every run, so this starts level with the store.
  const [dismissedBreaks, setDismissedBreaks] = useState(streakBreaks);

  // The notice removes itself: setState only inside the timeout callback
  useEffect(() => {
    if (streakBreaks === 0) return;
    const timer = setTimeout(() => setDismissedBreaks(streakBreaks), streakLostMs);
    return () => clearTimeout(timer);
  }, [streakBreaks]);

  if (hasStreakBadge(multiplier)) {
    // role="img" makes the label stand in for the terse "×3 9" inside
    return (
      <span
        className="streak-badge"
        role="img"
        aria-label={`Score multiplier times ${multiplier}, streak of ${streak} kills`}
      >
        {/* Re-keyed by multiplier: the pop replays on every step up */}
        <span key={multiplier} className="streak-mult">
          ×{multiplier}
        </span>
        <span className="streak-count">
          {streak}
          <span className="streak-label"> STREAK</span>
        </span>
      </span>
    );
  }

  if (streakBreaks > dismissedBreaks) {
    return (
      <span
        key={streakBreaks}
        className="streak-lost"
        role="status"
        style={{ animationDuration: `${streakLostMs}ms` }}
      >
        <span>STREAK</span> <span>LOST</span>
      </span>
    );
  }

  return null;
}

/**
 * Live typed-judgment readout. Subscribes to lastDecision/status so only this
 * row re-renders as decisions stream in (a few times per second).
 */
function AiReadout() {
  const log = useAiPilotStore((state) => state.decisionLog);
  const status = useAiPilotStore((state) => state.status);

  if (log.length === 0) {
    return (
      <div className="ai-readout-log empty">
        {status === 'error' ? 'SIGNAL LOST' : '…THINKING'}
      </div>
    );
  }

  // Newest first; the log scrolls (2 rows, hover expands to 5) and fades older
  // entries out as they shift down. Clears on game reset.
  return (
    <div
      className="ai-readout-log"
      title="Recent AI decisions — hover to expand, scroll for the full session"
    >
      {log.map((entry) => (
        <div
          key={entry.id}
          className={`ai-readout-entry mode-${entry.decision.mode.choice}`}
        >
          <span>MODE {entry.decision.mode.choice}</span>
          <span>X {entry.decision.aimHorizontal.choice}</span>
          <span>Y {entry.decision.aimVertical.choice}</span>
        </div>
      ))}
    </div>
  );
}

export function HUD() {
  // Subscribe only to the values we display
  const score = useGameStore((state) => state.score);
  const lives = useGameStore((state) => state.lives);
  const enemyScore = useGameStore((state) => state.enemyScore);
  const sector = useRunStore((state) => state.sector);
  const aiEnabled = useAiPilotStore((state) => state.enabled);
  const toggleAi = useAiPilotStore((state) => state.toggle);

  // Format scores with leading zeros (e.g., "000100")
  const formattedScore = score.toString().padStart(6, '0');
  const formattedEnemyScore = enemyScore.toString().padStart(6, '0');

  // Display lives as diamond symbols
  const livesDisplay = '◆'.repeat(lives);

  // "KeyP" -> "P" for the button hint
  const toggleKeyLabel = GAME_CONFIG.AI_PILOT.toggleKey.replace('Key', '');

  return (
    <>
      <div className={`hud${AI_PILOT_UNLOCKED ? ' ai-route' : ''}`}>
        <div className="hud-left">
          <div className="score-row">
            <div className="score">
              SCORE:{' '}
              <span key={score} className="score-value">
                {formattedScore}
              </span>
            </div>
            <StreakBadge />
          </div>
          <div className="hud-sub-row">
            <div className="enemy-score" title="Invaders that escaped past the ship (×10)">
              ENEMY: {formattedEnemyScore}
            </div>
            {/* The word is its own span so index.css can swap it for "SEC"
                where /ai-pilot leaves no room for it */}
            <div className="sector">
              <span className="sector-word">SECTOR</span> {sector}
            </div>
          </div>
        </div>
        <div className={`lives${lives === 1 ? ' danger' : ''}`}>
          LIVES: {livesDisplay}
        </div>
      </div>

      {/* Hidden feature: only shown when opened at the /ai-pilot route */}
      {AI_PILOT_UNLOCKED && (
        <>
          <div className="ai-hud">
            <button
              className={`ai-toggle${aiEnabled ? ' active' : ''}`}
              onClick={(event) => {
                toggleAi();
                // Drop focus so Space/Enter don't re-trigger the button mid-game
                event.currentTarget.blur();
              }}
            >
              {aiEnabled ? '■ AI PILOT ENGAGED' : `▶ AI PILOT  (${toggleKeyLabel})`}
            </button>
            {aiEnabled && <AiReadout />}
          </div>

          <AiStats />
          <MiniMap />
        </>
      )}
    </>
  );
}
