/**
 * Sector Director - runs the sectors of a run: spawn, clear, breather, next
 *
 * PATTERN: Module-level mutable state (like gameClock / collisionState), so
 * the sector, its schedule and the invader id sequence belong to the run
 * rather than to a component instance, and resetRun() can zero them.
 *
 * stepSectorDirector() is the whole decision: given the game time, how many
 * invaders are alive and how many have escaped, it says what to do this frame
 * (spawn these, sector cleared, sector started, take the banner down). It
 * touches no store - sectorRuntime.ts applies the result - so the tests drive
 * it with a fake clock.
 *
 * Flow, all in game-clock milliseconds (a pause just stops the clock):
 * 1. A sector starts: its whole spawn list is planned (sectorPlan.ts) and the
 *    first entry is released at once.
 * 2. Entries are released as they come due. A group that would push the board
 *    past SECTORS.maxConcurrent waits, and the rest of the schedule shifts by
 *    however long it waited.
 * 3. Everything released and nothing alive: the sector is cleared, with a
 *    bonus if nothing escaped during it. Then breatherMs with no spawns.
 * 4. The next sector starts.
 */

import { GAME_CONFIG } from '../config/gameConfig';
import type { InvaderType } from '../config/enemyConfigs';
import {
  getSectorParams,
  planSector,
  type Corridor,
  type Rng,
  type SpawnPlanEntry,
} from './sectorPlan';

const { SECTORS } = GAME_CONFIG;

// Narrowing by less than this is float noise from the frustum maths, not a
// real change of corridor
const WIDTH_EPSILON = 0.01;

export const sectorDirector = {
  /** Current sector; 0 until the first step of a run starts sector 1 */
  sector: 0,
  /** The current sector's spawn list, in time order */
  plan: [] as SpawnPlanEntry[],
  /** Index of the next plan entry to release */
  nextIndex: 0,
  /** Game time (ms) the current sector started */
  sectorStartMs: 0,
  /** How far the schedule has been pushed back by waits for room (ms) */
  offsetMs: 0,
  /** True while a due group is held back by the concurrency cap */
  waitingForRoom: false,
  /** Group of the entry released last, so the rest of a formation follows it in */
  admittedGroup: -1,
  /** Game time (ms) the breather ends; null while a sector is active */
  breatherEndMs: null as number | null,
  /** Game time (ms) the SECTOR n banner comes down; null when it is not up */
  bannerEndMs: null as number | null,
  /** The run's escapes count when the current sector started */
  escapesAtSectorStart: 0,
  /** Speeds this sector's invaders are given at spawn */
  approachSpeed: GAME_CONFIG.ENEMY_APPROACH_SPEED as number,
  attackSpeed: GAME_CONFIG.ENEMY_ATTACK_SPEED as number,
  /** Corridor width the current plan was fitted to */
  plannedWidth: 0,
  /** Invaders spawned this run - also the next id suffix */
  spawned: 0,
};

/** One invader to spawn now. Positions are fractions of the live spawn corridor. */
export interface SectorSpawn {
  id: string;
  xFrac: number;
  yFrac: number;
  invaderType: InvaderType;
  approachSpeed: number;
  attackSpeed: number;
}

export interface SectorClear {
  sector: number;
  /** Clean bonus to award (0 when something escaped) */
  bonus: number;
  /** True when no invader escaped during the sector */
  perfect: boolean;
}

export interface SectorStep {
  /** Invaders to spawn this frame, in order */
  spawns: readonly SectorSpawn[];
  /** Sector that started this frame, or null */
  sectorStarted: number | null;
  /** Set on the frame the sector was cleared */
  sectorCleared: SectorClear | null;
  /** True on the frame the SECTOR n banner has been up for introMs */
  bannerExpired: boolean;
}

const NO_SPAWNS: readonly SectorSpawn[] = Object.freeze([]);

/**
 * The answer on a frame with nothing to do - nearly all of them. One shared
 * object, so an uneventful step allocates nothing and the caller can test for
 * it by identity.
 */
export const IDLE_STEP: SectorStep = Object.freeze({
  spawns: NO_SPAWNS,
  sectorStarted: null,
  sectorCleared: null,
  bannerExpired: false,
});

function beginSector(
  sector: number,
  nowMs: number,
  escapes: number,
  corridor: Corridor,
  rng: Rng
): void {
  const params = getSectorParams(sector);
  const d = sectorDirector;

  d.sector = sector;
  d.plan = planSector({ sector, corridor, rng });
  d.nextIndex = 0;
  d.sectorStartMs = nowMs;
  d.offsetMs = 0;
  d.waitingForRoom = false;
  d.admittedGroup = -1;
  d.breatherEndMs = null;
  d.bannerEndMs = nowMs + SECTORS.introMs;
  d.escapesAtSectorStart = escapes;
  d.approachSpeed = params.approachSpeed;
  d.attackSpeed = params.attackSpeed;
  d.plannedWidth = corridor.boundsWidth;
}

/**
 * The corridor got narrower mid-sector (phone turned to portrait, window
 * resized): formations fitted to the old width could now wall it off, so the
 * entries not yet released are planned again for the new one. Same count;
 * the first of them a full interval from now.
 */
function replanRemaining(nowMs: number, corridor: Corridor, rng: Rng): void {
  const d = sectorDirector;
  const rest = planSector({
    sector: d.sector,
    corridor,
    rng,
    count: d.plan.length - d.nextIndex,
  });
  const restartAtMs =
    nowMs - d.sectorStartMs - d.offsetMs + getSectorParams(d.sector).spawnIntervalMs;

  d.plan.length = d.nextIndex;
  for (const entry of rest) {
    entry.atMs += restartAtMs;
    d.plan.push(entry);
  }
  d.admittedGroup = -1;
  d.waitingForRoom = false;
  d.plannedWidth = corridor.boundsWidth;
}

/**
 * One frame of the director. Call once per frame, only while playing.
 *
 * @param nowMs   game-clock time
 * @param alive   invaders on the board right now
 * @param escapes invaders that have escaped this run
 * @param corridor live playfield measurements, for planning a sector
 * @param rng     randomness for the plan (Math.random in the game)
 */
export function stepSectorDirector(
  nowMs: number,
  alive: number,
  escapes: number,
  corridor: Corridor,
  rng: Rng
): SectorStep {
  const d = sectorDirector;
  let sectorStarted: number | null = null;

  if (d.sector === 0 || (d.breatherEndMs !== null && nowMs >= d.breatherEndMs)) {
    // First frame of the run, or the breather is over
    beginSector(d.sector + 1, nowMs, escapes, corridor, rng);
    sectorStarted = d.sector;
  } else if (d.breatherEndMs !== null) {
    return IDLE_STEP;
  }

  let bannerExpired = false;
  if (d.bannerEndMs !== null && nowMs >= d.bannerEndMs) {
    d.bannerEndMs = null;
    bannerExpired = true;
  }

  if (d.nextIndex < d.plan.length && corridor.boundsWidth < d.plannedWidth - WIDTH_EPSILON) {
    replanRemaining(nowMs, corridor, rng);
  }

  // Release everything that has come due
  let spawns: SectorSpawn[] | null = null;
  while (d.nextIndex < d.plan.length) {
    const entry = d.plan[d.nextIndex];
    const dueMs = d.sectorStartMs + d.offsetMs + entry.atMs;
    if (nowMs < dueMs) break;

    // The first entry of a group decides for all of it: the group goes in
    // only when the whole of it fits under the cap. An empty board always
    // takes it, so a sector can never stall.
    if (entry.group !== d.admittedGroup) {
      const onBoard = alive + (spawns ? spawns.length : 0);
      if (onBoard > 0 && onBoard + entry.groupSize > SECTORS.maxConcurrent) {
        d.waitingForRoom = true;
        break;
      }
      if (d.waitingForRoom) {
        // It waited: everything after it moves back by the same amount
        d.offsetMs += nowMs - dueMs;
        d.waitingForRoom = false;
      }
      d.admittedGroup = entry.group;
    }

    (spawns ??= []).push({
      id: `enemy-${d.spawned++}`,
      xFrac: entry.xFrac,
      yFrac: entry.yFrac,
      invaderType: entry.invaderType,
      approachSpeed: d.approachSpeed,
      attackSpeed: d.attackSpeed,
    });
    d.nextIndex++;
  }

  // Cleared: everything released and the board empty. Never on a frame that
  // released something - `alive` was counted before those spawns.
  let sectorCleared: SectorClear | null = null;
  if (spawns === null && alive === 0 && d.nextIndex >= d.plan.length) {
    const perfect = escapes === d.escapesAtSectorStart;
    sectorCleared = {
      sector: d.sector,
      bonus: perfect ? SECTORS.cleanBonusPerSector * d.sector : 0,
      perfect,
    };
    d.breatherEndMs = nowMs + SECTORS.breatherMs;
    // The clear banner takes over and lasts the breather
    d.bannerEndMs = null;
    bannerExpired = false;
  }

  if (spawns === null && sectorStarted === null && sectorCleared === null && !bannerExpired) {
    return IDLE_STEP;
  }
  return { spawns: spawns ?? NO_SPAWNS, sectorStarted, sectorCleared, bannerExpired };
}

/** Back to before sector 1 for a new run. */
export function resetSectorDirector(): void {
  const d = sectorDirector;
  d.sector = 0;
  d.plan = [];
  d.nextIndex = 0;
  d.sectorStartMs = 0;
  d.offsetMs = 0;
  d.waitingForRoom = false;
  d.admittedGroup = -1;
  d.breatherEndMs = null;
  d.bannerEndMs = null;
  d.escapesAtSectorStart = 0;
  d.approachSpeed = GAME_CONFIG.ENEMY_APPROACH_SPEED;
  d.attackSpeed = GAME_CONFIG.ENEMY_ATTACK_SPEED;
  d.plannedWidth = 0;
  d.spawned = 0;
}
