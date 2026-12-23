import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from './gameStore';
import { GAME_CONFIG } from '../config';

const game = () => useGameStore.getState();

/** n plain (non-intercept) kills in a row. */
const kill = (n = 1) => {
  for (let i = 0; i < n; i++) game().registerKill(false);
};

describe('gameStore run counters', () => {
  beforeEach(() => {
    game().resetGame();
  });

  it('starts with no kills or escapes', () => {
    expect(game().kills).toBe(0);
    expect(game().escapes).toBe(0);
  });

  it('counts kills, not points', () => {
    game().startGame();
    kill(4); // 100 + 100 + 100 + 200
    game().registerKill(true); // x2 intercept: 400
    expect(game().score).toBe(900);
    expect(game().kills).toBe(5); // not 9

    game().addScore(250); // a bonus award must not read as 2.5 kills
    expect(game().score).toBe(1150);
    expect(game().kills).toBe(5);
    expect(game().streak).toBe(5); // nor touch the streak
  });

  it('counts an escape and still awards the enemy +10', () => {
    game().startGame();
    game().enemyEscaped();
    game().enemyEscaped();
    game().enemyEscaped();
    expect(game().escapes).toBe(3);
    expect(game().enemyScore).toBe(30);
  });

  it('startGame zeroes both counters along with the score', () => {
    game().startGame();
    kill();
    game().enemyEscaped();

    game().startGame(); // play again
    expect(game().phase).toBe('playing');
    expect(game().score).toBe(0);
    expect(game().enemyScore).toBe(0);
    expect(game().kills).toBe(0);
    expect(game().escapes).toBe(0);
  });

  it('resetGame zeroes both counters along with the score', () => {
    game().startGame();
    kill();
    game().enemyEscaped();

    game().resetGame(); // quit to menu
    expect(game().phase).toBe('menu');
    expect(game().score).toBe(0);
    expect(game().enemyScore).toBe(0);
    expect(game().kills).toBe(0);
    expect(game().escapes).toBe(0);
  });

  it('keeps the counters through pause and resume', () => {
    game().startGame();
    kill();
    game().enemyEscaped();

    game().pauseGame();
    game().resumeGame();
    expect(game().kills).toBe(1);
    expect(game().escapes).toBe(1);
  });
});

describe('gameStore streak and multiplier', () => {
  beforeEach(() => {
    game().resetGame();
    game().startGame();
  });

  it('a run starts with no streak at x1', () => {
    expect(game().streak).toBe(0);
    expect(game().multiplier).toBe(1);
    expect(game().bestStreak).toBe(0);
  });

  it('registerKill returns what the kill was worth', () => {
    kill(3);
    expect(game().registerKill(false)).toEqual({
      points: 200,
      streak: 4,
      multiplier: 2,
      tierUp: true,
    });
    expect(game().registerKill(true)).toEqual({
      points: 400,
      streak: 5,
      multiplier: 2,
      tierUp: false,
    });
  });

  it('shows the multiplier the latest kill earned, not the next one', () => {
    kill(3);
    expect(game().multiplier).toBe(1); // the 4th kill would pay x2, but has not happened
    kill();
    expect(game().multiplier).toBe(2);
    kill(3);
    expect(game().multiplier).toBe(2);
    kill();
    expect(game().multiplier).toBe(3);
  });

  it('accumulates over a run with an escape and a lost life', () => {
    // 5 straight: 100 x3, then 200 x2
    kill(5);
    expect(game().score).toBe(700);
    expect(game().streak).toBe(5);
    expect(game().multiplier).toBe(2);
    expect(game().bestStreak).toBe(5);

    // A leak breaks the streak but takes nothing already banked
    game().enemyEscaped();
    expect(game().streak).toBe(0);
    expect(game().multiplier).toBe(1);
    expect(game().bestStreak).toBe(5);
    expect(game().score).toBe(700);
    expect(game().kills).toBe(5);

    // 9 straight, the last an intercept: 100 x3, 200 x4, 300, then x3 doubled
    kill(8);
    expect(game().score).toBe(700 + 300 + 800 + 300);
    game().registerKill(true);
    expect(game().score).toBe(2100 + 600);
    expect(game().streak).toBe(9);
    expect(game().multiplier).toBe(3);
    expect(game().bestStreak).toBe(9);

    // A hit breaks it too
    game().loseLife();
    expect(game().lives).toBe(GAME_CONFIG.PLAYER_START_LIVES - 1);
    expect(game().streak).toBe(0);
    expect(game().multiplier).toBe(1);
    expect(game().bestStreak).toBe(9);

    // Back to x1: a shorter streak afterwards does not lower the best
    kill(2);
    expect(game().score).toBe(2700 + 200);
    expect(game().streak).toBe(2);
    expect(game().bestStreak).toBe(9);
    expect(game().kills).toBe(16);
    expect(game().escapes).toBe(1);
  });

  it('the hit that ends the run keeps the best streak for the game-over screen', () => {
    // Down to the last life first, so the streak is live when the fatal hit
    // lands and it is the game-over branch of loseLife that has to end it
    for (let i = 1; i < GAME_CONFIG.PLAYER_START_LIVES; i++) game().loseLife();
    expect(game().lives).toBe(1);
    expect(game().phase).toBe('playing');
    kill(6);
    expect(game().multiplier).toBe(2);

    game().loseLife();

    expect(game().phase).toBe('gameOver');
    expect(game().lives).toBe(0);
    expect(game().streak).toBe(0);
    expect(game().multiplier).toBe(1);
    expect(game().bestStreak).toBe(6);
    expect(game().kills).toBe(6);
  });

  it('counts a broken streak only once it had reached the badge (x2)', () => {
    expect(game().streakBreaks).toBe(0);

    // x1 -> x1: three kills never earned a badge, so nothing was lost
    kill(3);
    game().enemyEscaped();
    expect(game().streakBreaks).toBe(0);
    game().loseLife(); // nor with no streak at all
    expect(game().streakBreaks).toBe(0);

    // x1 -> x2 is a step up, not a break
    kill(4);
    expect(game().multiplier).toBe(2);
    expect(game().streakBreaks).toBe(0);

    // x2 -> x1 by a leak
    game().enemyEscaped();
    expect(game().streakBreaks).toBe(1);
    game().enemyEscaped(); // already broken: a second leak loses nothing more
    expect(game().streakBreaks).toBe(1);

    // x8 -> x1 by a hit
    kill(28);
    expect(game().multiplier).toBe(8);
    game().loseLife();
    expect(game().streakBreaks).toBe(2);
  });

  it('counts the streak the fatal hit breaks', () => {
    for (let i = 1; i < GAME_CONFIG.PLAYER_START_LIVES; i++) game().loseLife();
    kill(4);
    game().loseLife();

    expect(game().phase).toBe('gameOver');
    expect(game().streakBreaks).toBe(1);
  });

  it('counts a streak that reaches x2 and breaks before the HUD could render it', () => {
    // Same frame: the collision pass scores the 4th kill, then an invader
    // leaks. The multiplier reads 1 before and after, so only the count shows it.
    kill(3);
    expect(game().multiplier).toBe(1);
    kill();
    game().enemyEscaped();

    expect(game().multiplier).toBe(1);
    expect(game().streakBreaks).toBe(1);
  });

  it('pause and resume leave the streak alone', () => {
    kill(5);
    game().pauseGame();
    expect(game().streak).toBe(5);
    game().resumeGame();

    expect(game().streak).toBe(5);
    expect(game().multiplier).toBe(2);
    expect(game().bestStreak).toBe(5);

    kill(3); // and it carries on from where it was
    expect(game().multiplier).toBe(3);
  });

  it('startGame begins the next run at streak 0, x1, best 0', () => {
    kill(9);
    game().startGame(); // play again

    expect(game().streak).toBe(0);
    expect(game().multiplier).toBe(1);
    expect(game().bestStreak).toBe(0);
    expect(game().registerKill(false).points).toBe(100); // no multiplier carried over
  });

  it('startGame and resetGame zero the broken-streak count', () => {
    kill(4);
    game().enemyEscaped();
    expect(game().streakBreaks).toBe(1);
    game().startGame(); // play again
    expect(game().streakBreaks).toBe(0);

    kill(4);
    game().loseLife();
    expect(game().streakBreaks).toBe(1);
    game().resetGame(); // quit to menu
    expect(game().streakBreaks).toBe(0);
  });

  it('resetGame clears streak, multiplier and best streak', () => {
    kill(9);
    game().resetGame(); // quit to menu

    expect(game().streak).toBe(0);
    expect(game().multiplier).toBe(1);
    expect(game().bestStreak).toBe(0);
  });
});
