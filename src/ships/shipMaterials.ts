/**
 * Ship materials - per-ship adjustments to the look a model arrived with
 *
 * The roster comes from different authors, and some files are set up in ways
 * that do not suit this scene (see ShipConfig.glow and ShipConfig.metalness). Adjustments are applied
 * to the loaded model's own materials, which every copy of that ship shares
 * (menu, selector, player), and are assignments, not multipliers, so applying
 * them again is harmless.
 */

/** Anything that can walk its own nodes: a three.js scene, or a test double. */
interface Traversable {
  traverse: (visit: (node: unknown) => void) => void;
}

/** Per-ship adjustments; anything left out keeps what the model came with. */
export interface ShipLook {
  /** How strongly the model's glow map shows (1 = as authored) */
  glow?: number;
  /** The material's metalness factor (0 = painted, 1 = mirror-like metal) */
  metalness?: number;
}

/** Apply a ship's look to every material of its loaded model. */
export function applyShipLook(scene: Traversable, look: ShipLook): void {
  scene.traverse((node) => {
    const material = (node as { material?: unknown } | null)?.material;
    if (!material) return;
    for (const entry of Array.isArray(material) ? material : [material]) {
      // Only materials that have these settings (standard / physical ones)
      const target = entry as { emissiveIntensity?: unknown; metalness?: unknown };
      if (look.glow !== undefined && typeof target.emissiveIntensity === 'number') {
        target.emissiveIntensity = look.glow;
      }
      if (look.metalness !== undefined && typeof target.metalness === 'number') {
        target.metalness = look.metalness;
      }
    }
  });
}
