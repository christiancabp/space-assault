/**
 * Sector Plan - what a sector is made of, decided up front
 *
 * Pure rules, no stores / React / three (like systems/scoring.ts): the
 * director (sectorDirector.ts) asks for a plan at the start of each sector
 * and releases it on the game clock; the tests cover the rules directly.
 *
 * - getSectorParams(n): how many invaders, how often, how fast, and how
 *   likely a formation is, for sector n. Sector 1 is the game as it always was.
 * - pickInvaderType(n, rng): the invader mix by sector, as weights.
 * - FORMATIONS: small groups (row, column, wedge, flanks) as slot lists.
 * - planSector(): the sector's whole spawn list, in time order.
 *
 * HARD CONSTRAINT: invaders keep their spawn x / y and only move in z (the AI
 * pilot's grid and target lock depend on it). A formation is therefore only
 * about WHERE and WHEN its invaders spawn; nothing here moves them.
 *
 * Positions are fractions (0..1) of the live spawn corridor, turned into world
 * coordinates at the moment of spawning (createEnemy), so one plan works on a
 * wide desktop field and in the narrow portrait corridor.
 *
 * All numbers come from GAME_CONFIG.SECTORS and the ENEMY_* base values.
 */

import { GAME_CONFIG } from '../config/gameConfig';
import { REGULAR_INVADERS, type InvaderType } from '../config/enemyConfigs';

const { SECTORS } = GAME_CONFIG;

/** Source of randomness, 0 <= value < 1. Injected so tests can seed it. */
export type Rng = () => number;

// ============================================
// SECTOR PARAMETERS
// ============================================

export interface SectorParams {
  sector: number;
  enemyCount: number; // Invaders in the sector
  spawnIntervalMs: number; // Game time between spawns
  approachSpeed: number; // Units per second, before the dive
  attackSpeed: number; // Units per second, diving
  formationChance: number; // 0..1 chance that a spawn is a formation
}

/** The difficulty ramp: everything about sector n (1-based) that is not random. */
export function getSectorParams(sector: number): SectorParams {
  // `>= 1` also rejects NaN
  const n = sector >= 1 ? Math.floor(sector) : 1;
  const steps = n - 1;

  return {
    sector: n,
    enemyCount: Math.min(
      SECTORS.maxEnemies,
      SECTORS.baseEnemies + steps * SECTORS.enemiesPerSector
    ),
    spawnIntervalMs: Math.max(
      SECTORS.minSpawnIntervalMs,
      GAME_CONFIG.ENEMY_SPAWN_INTERVAL * SECTORS.spawnIntervalDecay ** steps
    ),
    approachSpeed:
      GAME_CONFIG.ENEMY_APPROACH_SPEED *
      Math.min(SECTORS.maxApproachScale, 1 + SECTORS.approachGrowth * steps),
    attackSpeed:
      GAME_CONFIG.ENEMY_ATTACK_SPEED *
      Math.min(SECTORS.maxAttackScale, 1 + SECTORS.attackGrowth * steps),
    formationChance:
      n < SECTORS.formationsFromSector
        ? 0
        : Math.min(
            SECTORS.maxFormationChance,
            SECTORS.baseFormationChance +
              SECTORS.formationChanceGrowth * (n - SECTORS.formationsFromSector)
          ),
  };
}

// ============================================
// INVADER MIX
// ============================================

type InvaderWeights = Readonly<Partial<Record<InvaderType, number>>>;
const MIX: readonly { fromSector: number; weights: InvaderWeights }[] = SECTORS.mix;

/**
 * Which invader a spawn in this sector uses, by the weights in SECTORS.mix
 * (starting values for the owner to tune: today the types differ only in
 * looks and hitbox). Only the regular invaders are ever considered, so the
 * boss is never spawned whatever the config says.
 */
export function pickInvaderType(sector: number, rng: Rng): InvaderType {
  // Bands are listed in ascending fromSector order: the last one reached applies
  let weights = MIX[0].weights;
  for (const band of MIX) {
    if (sector >= band.fromSector) weights = band.weights;
  }

  let total = 0;
  for (const type of REGULAR_INVADERS) total += weights[type] ?? 0;

  let roll = rng() * total;
  for (const type of REGULAR_INVADERS) {
    roll -= weights[type] ?? 0;
    if (roll < 0) return type;
  }
  // Only reachable with rng() === 1 or all-zero weights
  return REGULAR_INVADERS[REGULAR_INVADERS.length - 1];
}

// ============================================
// FORMATIONS
// ============================================

/** One invader of a formation: where it spawns, and how long after the first. */
export interface FormationSlot {
  xFrac: number; // 0 = left edge of the corridor, 1 = right edge
  yFrac: number; // 0 = bottom of the spawn range, 1 = top
  delayMs: number;
}

export type FormationKind = 'row' | 'column' | 'wedge' | 'flanks';

export interface FormationDef {
  minSize: number;
  maxSize: number;
  /**
   * The slots for a formation of `size` invaders, in arrival order with the
   * lead slot first at delay 0. Also asked for fewer than minSize (down to 2)
   * when a sector has only that many invaders left.
   */
  build: (size: number, rng: Rng) => FormationSlot[];
}

// Sideways distance between the ranks of a wedge, as a fraction of the corridor
const WEDGE_ARM = 0.15;

export const FORMATIONS: Record<FormationKind, FormationDef> = {
  // Side by side at one height, arriving together, with one lane left open
  row: {
    minSize: 3,
    maxSize: 4,
    build: (size, rng) => {
      const lanes = size + 1;
      const open = Math.min(lanes - 1, Math.floor(rng() * lanes));
      const yFrac = rng();
      const slots: FormationSlot[] = [];
      for (let lane = 0; lane < lanes; lane++) {
        if (lane !== open) slots.push({ xFrac: (lane + 0.5) / lanes, yFrac, delayMs: 0 });
      }
      return slots;
    },
  },

  // One behind the other in the same lane: hold position and keep firing
  column: {
    minSize: 3,
    maxSize: 3,
    build: (size, rng) => {
      const xFrac = rng();
      const yFrac = rng();
      const slots: FormationSlot[] = [];
      for (let i = 0; i < size; i++) {
        slots.push({ xFrac, yFrac, delayMs: i * SECTORS.columnDelayMs });
      }
      return slots;
    },
  },

  // A V seen from above: the point first, then a wing on each side per rank
  wedge: {
    minSize: 3,
    maxSize: 5,
    build: (size, rng) => {
      // Point kept far enough from the edges for two ranks of wings
      const center = 2 * WEDGE_ARM + rng() * (1 - 4 * WEDGE_ARM);
      const yFrac = rng();
      const slots: FormationSlot[] = [{ xFrac: center, yFrac, delayMs: 0 }];
      for (let rank = 1; slots.length < size; rank++) {
        const delayMs = rank * SECTORS.wedgeRankDelayMs;
        slots.push({ xFrac: center - rank * WEDGE_ARM, yFrac, delayMs });
        if (slots.length < size) {
          slots.push({ xFrac: center + rank * WEDGE_ARM, yFrac, delayMs });
        }
      }
      return slots;
    },
  },

  // Two on the left edge and two on the right, one above the other; the
  // middle stays open
  flanks: {
    minSize: 4,
    maxSize: 4,
    build: (size, rng) => {
      const low = rng() * 0.4;
      const high = low + 0.6;
      const corners: FormationSlot[] = [
        { xFrac: 0, yFrac: low, delayMs: 0 },
        { xFrac: 1, yFrac: low, delayMs: 0 },
        { xFrac: 0, yFrac: high, delayMs: 0 },
        { xFrac: 1, yFrac: high, delayMs: 0 },
      ];
      return corners.slice(0, size);
    },
  },
};

export const FORMATION_KINDS = Object.keys(FORMATIONS) as FormationKind[];

// ============================================
// GAP GUARANTEE
// ============================================

/**
 * What the planner needs to know about the playfield, in world units. The
 * corridor can be as narrow as ~6.4 (portrait phones) and ships are 1-3 wide.
 */
export interface Corridor {
  boundsWidth: number; // Width invaders spawn across (the live play bounds)
  shipWidth: number; // Selected ship's hitbox width
  invaderWidth: number; // Widest regular invader hitbox
}

/** Free width a group must leave: the ship plus a margin on each side. */
export function requiredGap(corridor: Corridor): number {
  return corridor.shipWidth + 2 * SECTORS.gapMargin;
}

/**
 * Widest continuous stretch of the corridor, inside its bounds, that none of
 * these invaders covers. Heights are ignored on purpose: two invaders in the
 * same lane at different heights still count as blocking that lane.
 */
export function largestFreeGap(xFracs: readonly number[], corridor: Corridor): number {
  const width = corridor.boundsWidth;
  const half = corridor.invaderWidth / 2;
  const centers = xFracs.map((xFrac) => xFrac * width).sort((a, b) => a - b);

  let widest = 0;
  let freeFrom = 0; // Right edge of everything blocked so far
  for (const center of centers) {
    widest = Math.max(widest, center - half - freeFrom);
    freeFrom = Math.max(freeFrom, Math.min(width, center + half));
  }
  return Math.max(widest, width - freeFrom);
}

/**
 * Thin a formation out until it leaves the required gap: drop one invader at
 * a time (whichever opens the widest gap, never the lead slot) down to a
 * single invader if the corridor is that narrow. A lone invader is always
 * allowed - that is the game as it was, and it can be sidestepped.
 *
 * The whole formation is measured as one group even when its slots arrive a
 * few hundred ms apart; that is stricter than needed and keeps the rule simple.
 */
export function fitFormation(
  slots: readonly FormationSlot[],
  corridor: Corridor
): readonly FormationSlot[] {
  const needed = requiredGap(corridor);
  const gapOf = (group: readonly FormationSlot[]) =>
    largestFreeGap(
      group.map((slot) => slot.xFrac),
      corridor
    );

  let fitted = slots;
  while (fitted.length > 1 && gapOf(fitted) < needed) {
    let dropIndex = fitted.length - 1;
    let widest = -1;
    // From the back, so a tie drops the later slot
    for (let i = fitted.length - 1; i >= 1; i--) {
      const gap = gapOf(fitted.filter((_, k) => k !== i));
      if (gap > widest) {
        widest = gap;
        dropIndex = i;
      }
    }
    fitted = fitted.filter((_, k) => k !== dropIndex);
  }
  return fitted;
}

// ============================================
// THE PLAN
// ============================================

export interface SpawnPlanEntry {
  atMs: number; // Offset from the start of the sector (game time)
  xFrac: number;
  yFrac: number;
  invaderType: InvaderType;
  // Entries of one formation share a group number and are adjacent in the
  // plan; a single invader is a group of 1. The director admits a group as a
  // whole against the concurrency cap.
  group: number;
  groupSize: number;
}

export interface PlanSectorInput {
  sector: number;
  corridor: Corridor;
  rng: Rng;
  /** Plan this many invaders instead of the sector's count (re-planning the rest of a sector). */
  count?: number;
}

/**
 * The sector's spawn list, sorted by time, first entry at 0.
 *
 * Each step is either one invader at a random spot (always, before
 * formationsFromSector) or, with the sector's formation chance, a formation
 * taken out of the sector's count and thinned to fit the corridor. After
 * either, the next spawn waits one normal interval.
 */
export function planSector({ sector, corridor, rng, count }: PlanSectorInput): SpawnPlanEntry[] {
  const params = getSectorParams(sector);
  const total = count ?? params.enemyCount;
  const plan: SpawnPlanEntry[] = [];
  let cursorMs = 0;

  for (let group = 0; plan.length < total; group++) {
    const remaining = total - plan.length;

    // The chance is checked first so sectors without formations never spend
    // a random number on the roll
    if (remaining >= 2 && params.formationChance > 0 && rng() < params.formationChance) {
      const kind =
        FORMATION_KINDS[Math.min(FORMATION_KINDS.length - 1, Math.floor(rng() * FORMATION_KINDS.length))];
      const def = FORMATIONS[kind];
      const wanted = def.minSize + Math.floor(rng() * (def.maxSize - def.minSize + 1));
      const size = Math.min(wanted, def.maxSize, remaining, SECTORS.maxConcurrent);
      const slots = fitFormation(def.build(size, rng), corridor);
      // One type for the whole group, so it reads as a formation
      const invaderType = pickInvaderType(params.sector, rng);

      for (const slot of slots) {
        plan.push({
          atMs: cursorMs + slot.delayMs,
          xFrac: slot.xFrac,
          yFrac: slot.yFrac,
          invaderType,
          group,
          groupSize: slots.length,
        });
      }
      cursorMs += slots[slots.length - 1].delayMs + params.spawnIntervalMs;
      continue;
    }

    plan.push({
      atMs: cursorMs,
      xFrac: rng(),
      yFrac: rng(),
      invaderType: pickInvaderType(params.sector, rng),
      group,
      groupSize: 1,
    });
    cursorMs += params.spawnIntervalMs;
  }

  return plan;
}
