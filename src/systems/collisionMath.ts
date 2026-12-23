/**
 * Collision Math - pure hit tests
 *
 * No stores, no three.js: just numbers in, boolean out, so it can be unit
 * tested. collisionSystem.ts does the bookkeeping around these.
 */

// Axis-aligned box, positioned by its center
export interface Hitbox {
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  depth: number;
}

/**
 * Check if two hitboxes intersect (AABB collision)
 * Returns true if the boxes overlap on all three axes
 */
export function boxesIntersect(a: Hitbox, b: Hitbox): boolean {
  return (
    Math.abs(a.x - b.x) < (a.width + b.width) / 2 &&
    Math.abs(a.y - b.y) < (a.height + b.height) / 2 &&
    Math.abs(a.z - b.z) < (a.depth + b.depth) / 2
  );
}

/**
 * Did two things overlap in z at any point during the frame?
 *
 * Both move in a straight line over the frame, so their separation
 * (a.z - b.z) also changes linearly from `before` to `after`. They overlapped
 * at some instant exactly when that span reaches inside (-reach, +reach).
 * With nothing moving this is the plain depth test.
 */
export function sweptZOverlap(
  aPrevZ: number,
  aZ: number,
  aDepth: number,
  bPrevZ: number,
  bZ: number,
  bDepth: number
): boolean {
  const reach = (aDepth + bDepth) / 2;
  const before = aPrevZ - bPrevZ;
  const after = aZ - bZ;
  return Math.min(before, after) < reach && Math.max(before, after) > -reach;
}

/**
 * AABB test with the z axis swept from each box's previous z to its current
 * one. x and y use the current positions (nothing moves sideways fast enough
 * to tunnel). Fast bullets and diving invaders close at 55 units/s - up to
 * 5.5 units in one clamped frame - which steps clean over a 1.2-deep invader
 * if only the end-of-frame positions are compared.
 *
 * Only right for pairs that keep their x/y and are always hittable (bullet vs
 * invader): then any z overlap during the frame was a real one.
 */
export function sweptBoxesIntersect(
  a: Hitbox,
  aPrevZ: number,
  b: Hitbox,
  bPrevZ: number
): boolean {
  return (
    Math.abs(a.x - b.x) < (a.width + b.width) / 2 &&
    Math.abs(a.y - b.y) < (a.height + b.height) / 2 &&
    sweptZOverlap(aPrevZ, a.z, a.depth, bPrevZ, b.z, b.depth)
  );
}

/**
 * Did two things pass clean through each other in z during the frame - apart
 * on one side before it, apart on the other side after it? This is the hit
 * an end-of-frame test misses; it says nothing about overlap at either end.
 */
export function passedThroughZ(
  aPrevZ: number,
  aZ: number,
  aDepth: number,
  bPrevZ: number,
  bZ: number,
  bDepth: number
): boolean {
  const reach = (aDepth + bDepth) / 2;
  const before = aPrevZ - bPrevZ;
  const after = aZ - bZ;
  return (before >= reach && after <= -reach) || (before <= -reach && after >= reach);
}

/**
 * The plain end-of-frame AABB test, plus the pass-through case.
 *
 * Narrower than sweptBoxesIntersect on purpose: an overlap that existed only
 * at the START of the frame does not count. Use it when x/y or "can be hit"
 * may have changed since then (the ship slides sideways, a roll or
 * invulnerability ends) - a full sweep would pair the old z overlap with the
 * new x/y and hit something that has already gone past.
 */
export function boxesIntersectOrPassed(
  a: Hitbox,
  aPrevZ: number,
  b: Hitbox,
  bPrevZ: number
): boolean {
  return (
    Math.abs(a.x - b.x) < (a.width + b.width) / 2 &&
    Math.abs(a.y - b.y) < (a.height + b.height) / 2 &&
    (Math.abs(a.z - b.z) < (a.depth + b.depth) / 2 ||
      passedThroughZ(aPrevZ, a.z, a.depth, bPrevZ, b.z, b.depth))
  );
}
