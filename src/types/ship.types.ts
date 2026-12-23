import type { GLTF } from 'three-stdlib'
import type { ObjectMap } from '@react-three/fiber'

/**
 * Ship Types - Type definitions for the ship system
 *
 * Defines configuration types for ships including transforms,
 * hitboxes, and engine mounts for future propulsion effects.
 */

// Available ship identifiers
export type ShipId =
  | 'rocketship'
  | 'guardians-ship'
  | 'planet-express'
  | 'rick-n-morty'
  | 'sayan-capsule'
  | 'space-shuttle'
  | 'starship'
  | 'tie-fighter'
  | 'time-machine';

// Engine mount for propulsion effects (future use)
export interface EngineMount {
  position: [number, number, number]; // Relative to ship center
  scale: number; // Effect size multiplier
  color?: string; // Override default flame color
}

// Transform configuration for positioning the model
export interface ShipTransform {
  scale: [number, number, number];
  rotation: [number, number, number]; // Euler angles
  positionOffset: [number, number, number]; // Offset from group center
}

// Hitbox for collision detection
export interface ShipHitbox {
  width: number;
  height: number;
  depth: number;
}

// Full ship configuration
export interface ShipConfig {
  id: ShipId;
  displayName: string;
  modelPath: string; // GLB under public/models/
  transform: ShipTransform;
  hitbox: ShipHitbox;
  engines: EngineMount[]; // For future propulsion effects
  // How strongly the model's own glow map shows (1 = as authored, the
  // default). Some downloads ship a full-strength emissive map over the whole
  // hull, which washes the ship out to white under bloom.
  glow?: number;
  // The material's metalness (0 = painted, 1 = mirror). A fully metallic hull
  // shows nothing of itself, only a reflection of the brightest thing around
  // it: from behind that is one hot white stripe. Left out = as authored.
  metalness?: number;
}


export type GLTFResult = GLTF & ObjectMap
