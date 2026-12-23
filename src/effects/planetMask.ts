/**
 * Planet mask - where the distant planet's disc is on screen
 *
 * One shader uniform shared by reference between SpaceBackdrop (which writes
 * it every frame) and the star field's material (which reads it). Stars are
 * meant to be infinitely far away, but as geometry they sit all through the
 * play field, nearer than the planet, so without this they would be drawn
 * across the planet's face. The star shader skips any pixel inside the disc.
 *
 * x, y: the disc's centre; z: its radius. All in drawing-buffer pixels (what
 * gl_FragCoord uses). Radius 0 means no planet is showing.
 */

import { Vector3 } from 'three';

export const planetMask = { value: new Vector3(0, 0, 0) };
