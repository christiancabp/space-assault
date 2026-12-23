/**
 * Game Store - Central game state management
 *
 * Handles the game state machine (menu → playing → gameOver),
 * score tracking (with the kill streak and its multiplier), and player lives.
 *
 * PATTERN: Zustand store with actions
 * - State is accessed via hooks: useGameStore(state => state.score)
 * - Actions modify state: useGameStore.getState().addScore(100)
 * - Can be accessed outside React: useGameStore.getState()
 */

import { create } from 'zustand';
import type { GamePhase } from '../types/game.types';
import { GAME_CONFIG } from '../config';
import { hasStreakBadge, scoreKill, type KillScore } from '../systems/scoring';

interface GameState {
  // State
  phase: GamePhase;
  score: number;
  lives: number;
  enemyScore: number; // Points the invaders earn — +10 each time one escapes past the ship
  kills: number; // Invaders shot down this run (counted, not derived from score)
  escapes: number; // Invaders that leaked past the ship this run
  streak: number; // Consecutive bullet kills; a leak or a hit ends it
  bestStreak: number; // Longest streak of the run (for the game-over screen)
  multiplier: number; // Multiplier the latest kill earned; 1 with no streak
  streakBreaks: number; // Times a badge-worthy (x2+) streak was broken this run; drives STREAK LOST

  // Actions
  startGame: () => void;
  endGame: () => void;
  pauseGame: () => void;
  resumeGame: () => void;
  openShipSelect: () => void;
  closeShipSelect: () => void;
  addScore: (points: number) => void;
  registerKill: (intercept: boolean) => KillScore;
  enemyEscaped: () => void;
  loseLife: () => void;
  resetGame: () => void;
}

// What a leak or a hit does to the streak (bestStreak stays). Breaking a
// streak that had earned the HUD badge is counted here rather than left for
// the HUD to infer from the multiplier: a streak can reach x2 and break inside
// one frame, between two renders, and would otherwise be lost unannounced.
function breakStreak(state: GameState) {
  return {
    streak: 0,
    multiplier: 1,
    streakBreaks: state.streakBreaks + (hasStreakBadge(state.multiplier) ? 1 : 0),
  };
}

export const useGameStore = create<GameState>((set, get) => ({
  // Initial state
  phase: 'menu',
  score: 0,
  lives: GAME_CONFIG.PLAYER_START_LIVES,
  enemyScore: 0,
  kills: 0,
  escapes: 0,
  streak: 0,
  bestStreak: 0,
  multiplier: 1,
  streakBreaks: 0,

  // Start a new game
  startGame: () => {
    set({
      phase: 'playing',
      score: 0,
      lives: GAME_CONFIG.PLAYER_START_LIVES,
      enemyScore: 0,
      kills: 0,
      escapes: 0,
      streak: 0,
      bestStreak: 0,
      multiplier: 1,
      streakBreaks: 0,
    });
  },

  // End the game (player lost all lives)
  endGame: () => {
    set({ phase: 'gameOver' });
  },

  // Pause gameplay
  pauseGame: () => {
    if (get().phase === 'playing') {
      set({ phase: 'paused' });
    }
  },

  // Resume from pause
  resumeGame: () => {
    if (get().phase === 'paused') {
      set({ phase: 'playing' });
    }
  },

  // Open the ship selector (reached from the menu)
  openShipSelect: () => {
    set({ phase: 'shipSelect' });
  },

  // Close the ship selector and return to the menu
  closeShipSelect: () => {
    set({ phase: 'menu' });
  },

  // Add points to score (bonus awards; a kill goes through registerKill)
  addScore: (points: number) => {
    set((state) => ({ score: state.score + points }));
  },

  // A bullet destroyed an invader: score it by the streak rules and count it,
  // all in one update so score, kills and streak can't be seen out of step.
  // Returns what the kill was worth, for the caller's feedback.
  registerKill: (intercept: boolean) => {
    const state = get();
    const result = scoreKill(state.streak, intercept);
    set({
      score: state.score + result.points,
      kills: state.kills + 1, // counted here, never derived from the score
      streak: result.streak,
      bestStreak: Math.max(state.bestStreak, result.streak),
      multiplier: result.multiplier,
    });
    return result;
  },

  // An invader escaped past the ship — award the enemy 10 points and end
  // the streak (bestStreak stays)
  enemyEscaped: () => {
    set((state) => ({
      enemyScore: state.enemyScore + 10,
      escapes: state.escapes + 1,
      ...breakStreak(state),
    }));
  },

  // Lose a life - triggers game over if no lives left. A hit also ends the
  // streak (bestStreak stays)
  loseLife: () => {
    const state = get();
    if (state.lives <= 1) {
      // Last life lost - game over
      set({ lives: 0, phase: 'gameOver', ...breakStreak(state) });
    } else {
      set({ lives: state.lives - 1, ...breakStreak(state) });
    }
  },

  // Reset to initial state (back to menu)
  resetGame: () => {
    set({
      phase: 'menu',
      score: 0,
      lives: GAME_CONFIG.PLAYER_START_LIVES,
      enemyScore: 0,
      kills: 0,
      escapes: 0,
      streak: 0,
      bestStreak: 0,
      multiplier: 1,
      streakBreaks: 0,
    });
  },
}));
