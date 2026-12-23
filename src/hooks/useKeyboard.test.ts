import { describe, expect, it } from 'vitest';
import { recordKeyDown, recordKeyUp, shouldSwallowKey } from './useKeyboard';
import type { GamePhase } from '../types/game.types';

describe('shouldSwallowKey', () => {
  const gameKeys = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

  it('swallows Space and the arrows during play', () => {
    for (const code of gameKeys) expect(shouldSwallowKey(code, 'playing')).toBe(true);
  });

  it('leaves them to the page in every other phase (pause-screen sliders need the arrows)', () => {
    const notPlaying: GamePhase[] = ['paused', 'menu', 'shipSelect', 'gameOver'];
    for (const phase of notPlaying) {
      for (const code of gameKeys) expect(shouldSwallowKey(code, phase)).toBe(false);
    }
  });

  it('never swallows other keys', () => {
    for (const code of ['KeyA', 'KeyW', 'Enter', 'Tab', 'Escape', 'KeyP']) {
      expect(shouldSwallowKey(code, 'playing')).toBe(false);
    }
  });
});

describe('pressed-key tracking', () => {
  it('holds a key from keydown to keyup', () => {
    const keys = new Set<string>();
    recordKeyDown(keys, 'KeyA', false);
    recordKeyDown(keys, 'Space', false);
    expect([...keys].sort()).toEqual(['KeyA', 'Space']);

    recordKeyUp(keys, 'KeyA');
    expect([...keys]).toEqual(['Space']);
  });

  it('a Cmd shortcut does not leave its letter stuck down', () => {
    // macOS Cmd+A: keydown Meta, keydown A (metaKey set), NO keyup for A,
    // keyup Meta
    const keys = new Set<string>();
    recordKeyDown(keys, 'MetaLeft', true);
    recordKeyDown(keys, 'KeyA', true);
    // Never counted as held: its release will not be reported
    expect(keys.has('KeyA')).toBe(false);

    recordKeyUp(keys, 'MetaLeft');
    expect(keys.size).toBe(0);
  });

  it('a key held before Cmd and released during it is dropped when Cmd comes up', () => {
    const keys = new Set<string>();
    recordKeyDown(keys, 'KeyD', false);
    recordKeyDown(keys, 'MetaRight', true);
    // D released here: the browser sends no keyup
    recordKeyUp(keys, 'MetaRight');

    expect(keys.size).toBe(0);
  });
});
