import { describe, expect, it } from 'vitest';
import { floaterClassName } from './floaterClass';

describe('floaterClassName', () => {
  it('a plain floater gets the base class only', () => {
    expect(floaterClassName()).toBe('score-floater');
    expect(floaterClassName(undefined)).toBe('score-floater');
  });

  it('an intercept floater adds its variant, which index.css styles', () => {
    expect(floaterClassName('intercept')).toBe('score-floater intercept');
  });
});
