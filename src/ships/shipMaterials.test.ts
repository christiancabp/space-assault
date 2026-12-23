import { describe, expect, it } from 'vitest';
import { applyShipLook } from './shipMaterials';
import { SHIP_CONFIGS } from '../config/shipConfigs';

/** A tiny stand-in for a loaded model: nodes, some with materials. */
function fakeScene(nodes: Array<{ material?: unknown }>) {
  return {
    nodes,
    traverse(visit: (node: unknown) => void) {
      for (const node of nodes) visit(node);
    },
  };
}

describe('applyShipLook', () => {
  it('sets the glow on every material, single or in a list', () => {
    const hull = { emissiveIntensity: 1 };
    const wingA = { emissiveIntensity: 1 };
    const wingB = { emissiveIntensity: 1 };
    const scene = fakeScene([{ material: hull }, { material: [wingA, wingB] }, {}]);

    applyShipLook(scene, { glow: 0.12 });

    expect(hull.emissiveIntensity).toBe(0.12);
    expect(wingA.emissiveIntensity).toBe(0.12);
    expect(wingB.emissiveIntensity).toBe(0.12);
  });

  it('sets metalness, and only what was asked for', () => {
    const hull = { emissiveIntensity: 1, metalness: 1 };
    applyShipLook(fakeScene([{ material: hull }]), { metalness: 0.45 });
    expect(hull).toEqual({ emissiveIntensity: 1, metalness: 0.45 });

    applyShipLook(fakeScene([{ material: hull }]), { glow: 0.2 });
    expect(hull).toEqual({ emissiveIntensity: 0.2, metalness: 0.45 });

    applyShipLook(fakeScene([{ material: hull }]), {});
    expect(hull).toEqual({ emissiveIntensity: 0.2, metalness: 0.45 });
  });

  it('is an assignment, not a multiplier: applying it twice changes nothing', () => {
    const hull = { emissiveIntensity: 1, metalness: 1 };
    const scene = fakeScene([{ material: hull }]);
    applyShipLook(scene, { glow: 0.12, metalness: 0.45 });
    applyShipLook(scene, { glow: 0.12, metalness: 0.45 });
    expect(hull).toEqual({ emissiveIntensity: 0.12, metalness: 0.45 });
  });

  it('can restore the authored look', () => {
    const hull = { emissiveIntensity: 0.12, metalness: 0.45 };
    applyShipLook(fakeScene([{ material: hull }]), { glow: 1, metalness: 1 });
    expect(hull).toEqual({ emissiveIntensity: 1, metalness: 1 });
  });

  it('leaves materials without these settings alone', () => {
    const basic = { color: 'red' };
    applyShipLook(fakeScene([{ material: basic }]), { glow: 0.12, metalness: 0.4 });
    expect(basic).toEqual({ color: 'red' });
  });
});

describe('ship look config', () => {
  it('tames Starship (glow map and mirror finish) and keeps every value sane', () => {
    expect(SHIP_CONFIGS.starship.glow).toBeLessThan(0.3);
    expect(SHIP_CONFIGS.starship.metalness).toBeLessThan(0.7);
    for (const config of Object.values(SHIP_CONFIGS)) {
      for (const value of [config.glow, config.metalness]) {
        if (value === undefined) continue;
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    }
  });
});
