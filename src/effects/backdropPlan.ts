/**
 * Backdrop plan - what drifts across the far sky, and where it is
 *
 * Distant planets the ship flies toward and past, and the occasional
 * shooting star.
 * Pure (no three.js / React): randomness comes in as an rng, and positions
 * come out as fractions of the visible frame, so SpaceBackdrop.tsx can place
 * them on any screen shape and the rules can be unit-tested.
 *
 * Frame fractions: 0 is the centre of the view; x = +-1 are the left/right
 * edges (half-widths), y = +-1 the bottom/top edges (half-heights, + is up).
 */

import { GAME_CONFIG } from '../config';

const B = GAME_CONFIG.BACKDROP;

interface Range {
  min: number;
  max: number;
}

const lerp = (from: number, to: number, t: number) => from + (to - from) * t;
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/** A value inside the range, picked by one rng draw. */
export function pickIn(range: Range, rng: () => number): number {
  return lerp(range.min, range.max, clamp01(rng()));
}

// ---------------------------------------------------------------------------
// Planets
// ---------------------------------------------------------------------------
//
// A planet is something the ship flies TOWARD and then past. A fixed object
// you approach does not scroll across the view at a constant size: it starts
// small, close to the point you are heading for, and both grows and slides
// outward from that point as the distance closes. That is exactly what the
// star field does, and it is what sells "we are moving forward".
//
// All of it follows from one number, the nearness n = (distance at first
// sight) / (distance now): seen size and offset from the heading both scale
// with n.
//
// n grows at a steady RATE (the same percentage every second), not the way a
// steady speed would make it grow. A steady speed gives n = 1 / (1 - t / T):
// next to no change for minutes, then nearly all of it in the last seconds,
// and the owner's reaction to that was that the planet did not seem to get
// bigger at all. The eye judges growth as a percentage, so a constant
// percentage is what reads as "bigger and bigger the whole way".

export interface PlanetPass {
  /** Which side of our heading it lies on: -1 left, 1 right */
  side: -1 | 1;
  /** Where it first appears, measured from the heading: x outward in half-widths, y upward in half-heights */
  offsetX: number;
  offsetY: number;
  /** How big it looks at first sight (radius, in half-heights) */
  startRadius: number;
  /** Seconds until it looks `grownBy` times bigger */
  seconds: number;
  /** [day side, band colour] */
  palette: readonly [string, string];
  ringed: boolean;
  /** Ring tilt and band pattern, so no two planets look the same */
  tilt: number;
  bands: number;
  seed: number;
}

/** Where a planet is and how big it looks. x/y are measured from the heading. */
export interface PlanetPose {
  x: number;
  y: number;
  /** Seen radius, in half-heights */
  radius: number;
  nearness: number;
  /** 0..1: it emerges from the dark over its first seconds (and sinks back if it outstays its pass) */
  fade: number;
}

/** Plan one planet's fly-by. */
export function planPlanetPass(rng: () => number): PlanetPass {
  const P = B.planets;
  const side = rng() < 0.5 ? -1 : 1;
  const palettes = P.palettes;
  const palette = palettes[Math.min(palettes.length - 1, Math.floor(rng() * palettes.length))];
  return {
    side,
    offsetX: pickIn(P.startOffsetX, rng),
    offsetY: pickIn(P.startOffsetY, rng),
    startRadius: pickIn(P.startRadius, rng),
    seconds: pickIn(P.passSeconds, rng),
    palette: [palette[0], palette[1]],
    ringed: rng() < P.ringChance,
    tilt: lerp(0.9, 1.45, rng()),
    bands: lerp(5, 13, rng()),
    seed: rng() * 100,
  };
}

/**
 * How much nearer the planet is than at first sight (1 = just appeared).
 * It grows by the same percentage every second and reaches `grownBy` at
 * pass.seconds. Capped, so it stays finite if left running.
 */
export function planetNearness(pass: PlanetPass, elapsedSeconds: number): number {
  const P = B.planets;
  if (elapsedSeconds <= 0) return 1;
  return Math.min(P.maxNearness, Math.pow(P.grownBy, elapsedSeconds / pass.seconds));
}

/**
 * The longest a pass can last: the seconds until the nearness cap. On most
 * screens the planet has slid out of the frame well before this.
 */
export function planetLongestSeconds(pass: PlanetPass): number {
  const P = B.planets;
  return (pass.seconds * Math.log(P.maxNearness)) / Math.log(P.grownBy);
}

/**
 * How much of its planned size the planet is drawn at on this frame shape.
 * Its radius is planned in half-heights, which on a narrow (portrait) frame
 * would fill the width, so there it is sized by the width instead.
 */
export function planetSizeOnFrame(aspect: number): number {
  return Math.min(1, Math.max(aspect, 0.01) / 1.2);
}

/** Where the planet is, how big it looks and how visible it is, `elapsedSeconds` into its pass. */
export function planetPose(pass: PlanetPass, elapsedSeconds: number): PlanetPose {
  const nearness = planetNearness(pass, elapsedSeconds);
  const fadeSeconds = B.planets.fadeInSeconds;
  // Out of the dark at the start, and back into it before the cap, so a
  // planet that is still in view when its time is up does not blink out
  const fadeIn = elapsedSeconds / fadeSeconds;
  const fadeOut = (planetLongestSeconds(pass) - elapsedSeconds) / fadeSeconds;
  return {
    x: pass.side * pass.offsetX * nearness,
    y: pass.offsetY * nearness,
    radius: pass.startRadius * nearness,
    nearness,
    fade: clamp01(Math.min(fadeIn, fadeOut)),
  };
}

/**
 * True once the planet's whole disc has left the frame (or the pass has run
 * its cap). A ring reaches about twice as far as the disc and is still in
 * view at that moment: see ringTrail.
 *
 * @param heading where the ship is heading, in frame fractions (the point the
 *                planet's x/y are measured from)
 * @param aspect  frame width / height (the radius is in half-heights, and
 *                drawn smaller on a narrow frame: planetSizeOnFrame)
 */
export function planetHasPassed(
  pose: PlanetPose,
  heading: { x: number; y: number },
  aspect: number
): boolean {
  if (pose.nearness >= B.planets.maxNearness) return true;
  const centreX = heading.x + pose.x;
  const centreY = heading.y + pose.y;
  const seenRadius = pose.radius * planetSizeOnFrame(aspect);
  const radiusInWidths = seenRadius / Math.max(aspect, 0.01);
  return (
    centreX - radiusInWidths > 1 ||
    centreX + radiusInWidths < -1 ||
    centreY - seenRadius > 1 ||
    centreY + seenRadius < -1
  );
}

/**
 * How much of a ring is left, 1..0, `secondsSinceDiscLeft` after its planet
 * went out of view. The ring is still on screen then: removing it with the
 * disc blinks it out, and keeping it until it has slid off leaves a pale band
 * in the corner for most of a minute. So it thins out over a few seconds.
 */
export function ringTrail(secondsSinceDiscLeft: number): number {
  if (secondsSinceDiscLeft <= 0) return 1;
  return clamp01(1 - secondsSinceDiscLeft / B.planets.ringTrailSeconds);
}

// ---------------------------------------------------------------------------
// Shooting stars
// ---------------------------------------------------------------------------

export interface ShootingStar {
  /** Where it appears: x in half-widths, y in half-heights */
  x0: number;
  y0: number;
  /** Unit direction of travel (y is always downward) */
  dirX: number;
  dirY: number;
  /** How far it flies and how long the streak is, in half-heights */
  travel: number;
  length: number;
  seconds: number;
}

/** Plan one shooting star: it starts in the upper sky and falls at a slant. */
export function planShootingStar(rng: () => number): ShootingStar {
  const S = B.shootingStars;
  const heading = rng() < 0.5 ? -1 : 1;
  // 15 to 50 degrees below the horizontal
  const slant = lerp(0.26, 0.87, rng());
  return {
    x0: lerp(-0.85, 0.85, rng()),
    y0: lerp(0.2, 0.92, rng()),
    dirX: heading * Math.cos(slant),
    dirY: -Math.sin(slant),
    travel: pickIn(S.travel, rng),
    length: pickIn(S.length, rng),
    seconds: pickIn(S.durationSeconds, rng),
  };
}

/** How far along its path the head is at progress t, in half-heights (eases out). */
export function shootingStarDistance(star: ShootingStar, t: number): number {
  const p = clamp01(t);
  return star.travel * (1 - (1 - p) * (1 - p));
}

/** 0..1 brightness over its life: a quick flare, then a longer fade. */
export function shootingStarGlow(t: number): number {
  if (t <= 0 || t >= 1) return 0;
  return t < 0.15 ? t / 0.15 : (1 - t) / 0.85;
}

// ---------------------------------------------------------------------------
// The sky right now
// ---------------------------------------------------------------------------

/**
 * What is in the sky at this moment, in seconds on the scenery clock.
 * Module-level mutable state (like gameClock), advanced by SpaceBackdrop.
 * Not reset between runs: the sky does not restart because a game did.
 *
 * Handy from the console: `sky.nextStarAt = 0` sends a shooting star now,
 * `sky.planet = null; sky.nextPlanetAt = 0` brings the next planet at once.
 */
export const sky = {
  clock: 0,
  // discLeftAt: when its disc went out of view (a ring trails on after that)
  planet: null as { pass: PlanetPass; startedAt: number; discLeftAt: number | null } | null,
  nextPlanetAt: B.planets.firstAfterSeconds as number,
  star: null as { plan: ShootingStar; startedAt: number } | null,
  nextStarAt: B.shootingStars.everySeconds.min as number,
};
