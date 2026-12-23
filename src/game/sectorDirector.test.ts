import { beforeEach, describe, expect, it } from 'vitest';
import { GAME_CONFIG } from '../config';
import {
  IDLE_STEP,
  resetSectorDirector,
  sectorDirector,
  stepSectorDirector,
  type SectorStep,
} from './sectorDirector';
import { getSectorParams, type Corridor, type SpawnPlanEntry } from './sectorPlan';

const { SECTORS } = GAME_CONFIG;
const INTERVAL = GAME_CONFIG.ENEMY_SPAWN_INTERVAL;
const FRAME = 16;

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CORRIDOR: Corridor = { boundsWidth: 20, shipWidth: 1, invaderWidth: 1.82 };
let rng = seeded(1);

/** One director step at `nowMs` with the given board. */
const step = (nowMs: number, alive = 0, escapes = 0, corridor: Corridor = CORRIDOR): SectorStep =>
  stepSectorDirector(nowMs, alive, escapes, corridor, rng);

/** A fake game: a clock, the invaders alive and the escapes so far. */
function makeGame(startMs = 0) {
  const game = {
    now: startMs,
    alive: 0,
    escapes: 0,
    ids: [] as string[],
    /** Advance one frame and run the director; spawned invaders join the board. */
    frame(): SectorStep {
      game.now += FRAME;
      const result = step(game.now, game.alive, game.escapes);
      game.alive += result.spawns.length;
      for (const spawn of result.spawns) game.ids.push(spawn.id);
      return result;
    },
    /** Frames until `done` says so; returns that step. */
    until(done: (result: SectorStep) => boolean, maxFrames = 100000): SectorStep {
      for (let i = 0; i < maxFrames; i++) {
        const result = game.frame();
        if (done(result)) return result;
      }
      throw new Error('never happened');
    },
    /** Play the current sector to its clear, shooting each invader as it appears. */
    clearSector(leak = 0): SectorStep {
      return game.until((result) => {
        if (result.spawns.length > 0) {
          const escaping = Math.min(leak, game.alive);
          leak -= escaping;
          game.escapes += escaping;
          game.alive = 0;
        }
        return result.sectorCleared !== null;
      });
    },
  };
  return game;
}

/** Hand-written plan entry (a single unless a group is given). */
function entry(atMs: number, group: number, groupSize = 1): SpawnPlanEntry {
  return { atMs, xFrac: 0.5, yFrac: 0.5, invaderType: 'invader5', group, groupSize };
}

beforeEach(() => {
  resetSectorDirector();
  rng = seeded(1);
});

describe('sectorDirector: start of a run', () => {
  it('starts sector 1 on the first frame with an immediate first spawn', () => {
    const result = step(16);

    expect(result.sectorStarted).toBe(1);
    expect(result.sectorCleared).toBeNull();
    expect(result.spawns).toHaveLength(1);
    expect(result.spawns[0].id).toBe('enemy-0');
    expect(sectorDirector.sector).toBe(1);
  });

  it('spawns carry the plan position, a regular type and the sector speeds', () => {
    const [spawn] = step(16).spawns;
    const planned = sectorDirector.plan[0];

    expect(spawn.xFrac).toBe(planned.xFrac);
    expect(spawn.yFrac).toBe(planned.yFrac);
    expect(spawn.invaderType).toBe(planned.invaderType);
    expect(spawn.approachSpeed).toBe(GAME_CONFIG.ENEMY_APPROACH_SPEED);
    expect(spawn.attackSpeed).toBe(GAME_CONFIG.ENEMY_ATTACK_SPEED);
  });

  it('plans the whole sector up front', () => {
    step(16);
    expect(sectorDirector.plan).toHaveLength(8);
    expect(sectorDirector.nextIndex).toBe(1);
  });
});

describe('sectorDirector: spawn cadence', () => {
  it('waits a full spawn interval of game time between singles', () => {
    step(16);

    expect(step(32, 1)).toBe(IDLE_STEP);
    expect(step(16 + INTERVAL - 1, 1)).toBe(IDLE_STEP);

    const due = step(16 + INTERVAL, 1);
    expect(due.spawns.map((s) => s.id)).toEqual(['enemy-1']);
    expect(due.sectorStarted).toBeNull();

    expect(step(16 + INTERVAL + 16, 2).spawns).toHaveLength(0);
    expect(step(16 + 2 * INTERVAL, 2).spawns.map((s) => s.id)).toEqual(['enemy-2']);
  });

  it('keeps to the schedule rather than drifting with the frame times', () => {
    step(16);
    // Each spawn is noticed a few ms late; the next is still due on the grid
    expect(step(16 + INTERVAL + 9, 1).spawns).toHaveLength(1);
    expect(step(16 + 2 * INTERVAL - 1, 2).spawns).toHaveLength(0);
    expect(step(16 + 2 * INTERVAL, 2).spawns).toHaveLength(1);
  });

  it('does not burst when the clock was frozen (pause) and then continues', () => {
    step(16);

    // Paused: the game clock holds, so the same time is seen again and again
    for (let i = 0; i < 100; i++) expect(step(500, 1)).toBe(IDLE_STEP);

    // Resumed: the rest of the interval still has to pass
    expect(step(16 + INTERVAL - 1, 1).spawns).toHaveLength(0);
    expect(step(16 + INTERVAL, 1).spawns).toHaveLength(1);
  });

  it('releases a whole sector, in order, and nothing more', () => {
    const game = makeGame();
    game.until(() => sectorDirector.nextIndex >= sectorDirector.plan.length);
    expect(game.ids).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((n) => `enemy-${n}`));

    // Invaders still alive: the sector stays open and nothing else spawns
    for (let i = 0; i < 1000; i++) expect(game.frame()).toBe(IDLE_STEP);
    expect(game.ids).toHaveLength(8);
  });

  it('releases a formation slot by slot on its own delays', () => {
    step(0);
    // A wedge of three after the opening single: point, then both wings
    sectorDirector.plan = [
      sectorDirector.plan[0],
      entry(1000, 1, 3),
      entry(1350, 1, 3),
      entry(1350, 1, 3),
      entry(2850, 2),
    ];

    expect(step(999, 1).spawns).toHaveLength(0);
    expect(step(1000, 1).spawns).toHaveLength(1);
    expect(step(1349, 2).spawns).toHaveLength(0);
    expect(step(1350, 2).spawns).toHaveLength(2);
    expect(step(2849, 4).spawns).toHaveLength(0);
    expect(step(2850, 4).spawns).toHaveLength(1);
  });
});

describe('sectorDirector: concurrency cap', () => {
  const FULL = SECTORS.maxConcurrent;

  it('a due spawn waits while the board is full', () => {
    step(16);

    for (let t = 16 + INTERVAL; t < 16 + INTERVAL + 2000; t += FRAME) {
      expect(step(t, FULL).spawns).toHaveLength(0);
    }
    expect(sectorDirector.nextIndex).toBe(1);
  });

  it('spawns as soon as there is room and shifts the rest of the schedule', () => {
    step(16);

    // Due at 1516, but full until 2300
    expect(step(16 + INTERVAL, FULL).spawns).toHaveLength(0);
    expect(step(2000, FULL).spawns).toHaveLength(0);
    expect(step(2300, FULL - 1).spawns.map((s) => s.id)).toEqual(['enemy-1']);

    // The next one keeps its distance: a full interval after 2300, not after 1516
    expect(step(16 + 2 * INTERVAL, 1).spawns).toHaveLength(0);
    expect(step(2300 + INTERVAL - 1, 1).spawns).toHaveLength(0);
    expect(step(2300 + INTERVAL, 1).spawns.map((s) => s.id)).toEqual(['enemy-2']);
    expect(step(2300 + 2 * INTERVAL, 2).spawns.map((s) => s.id)).toEqual(['enemy-3']);
  });

  it('a formation waits until all of it fits, then arrives whole', () => {
    step(0);
    sectorDirector.plan = [
      sectorDirector.plan[0],
      entry(1000, 1, 3),
      entry(1000, 1, 3),
      entry(1400, 1, 3),
      entry(2900, 2),
    ];

    // Room for two more, not three
    expect(step(1000, FULL - 2).spawns).toHaveLength(0);
    expect(step(1200, FULL - 2).spawns).toHaveLength(0);

    // Room for three: the first two slots go at once...
    expect(step(1500, FULL - 3).spawns).toHaveLength(2);
    // ...and the third keeps its 400 ms delay from the shifted start, even
    // though the board is now nearly full again
    expect(step(1899, FULL - 1).spawns).toHaveLength(0);
    expect(step(1900, FULL - 1).spawns).toHaveLength(1);

    // The single behind it moved by the same 500 ms
    expect(step(3399, 1).spawns).toHaveLength(0);
    expect(step(3400, 1).spawns).toHaveLength(1);
  });

  it('never goes over the cap across many sectors when nothing is shot', () => {
    const game = makeGame();
    let peak = 0;
    for (let i = 0; i < 40000; i++) {
      game.frame();
      peak = Math.max(peak, game.alive);
      // An invader lives about 6 s; let the oldest go now and then
      if (i % 40 === 0 && game.alive > 0) game.alive--;
    }
    expect(sectorDirector.sector).toBeGreaterThan(3);
    expect(peak).toBeLessThanOrEqual(FULL);
  });

  it('an empty board always takes the next group, so the sector cannot stall', () => {
    step(0);
    sectorDirector.plan = [sectorDirector.plan[0], entry(1000, 1, FULL + 5)];
    expect(step(1000, 0).spawns).toHaveLength(1);
  });

  // Group numbers restart at 0 with every plan. A group must not pass for
  // the rest of the one released last just because the numbers match.
  it('the first group of a re-plan faces the cap, even numbered like the last one released', () => {
    const narrow: Corridor = { ...CORRIDOR, boundsWidth: 6.4 };
    step(0);
    // A column whose lead is out, the other two still to come
    sectorDirector.plan = [
      sectorDirector.plan[0],
      entry(400, 0, 3),
      entry(800, 0, 3),
      entry(2300, 1),
    ];
    expect(sectorDirector.admittedGroup).toBe(0);

    // The corridor narrows mid-formation: what is left is planned again
    expect(step(16, FULL, 0, narrow).spawns).toHaveLength(0);
    expect(sectorDirector.plan).toHaveLength(4);
    const next = sectorDirector.plan[1];
    expect(next.group).toBe(0);
    const dueMs = sectorDirector.sectorStartMs + next.atMs;
    expect(dueMs).toBeGreaterThan(16);

    // Due, but the board is full: it waits like any new group
    expect(step(dueMs, FULL, 0, narrow).spawns).toHaveLength(0);
    expect(sectorDirector.waitingForRoom).toBe(true);
    expect(step(dueMs + 500, FULL - 1, 0, narrow).spawns.map((s) => s.id)).toEqual(['enemy-1']);
  });

  it('the first group of a new sector faces the cap, even numbered like the last one released', () => {
    step(0);
    // A one-group sector, so sector 1 ends on group 0 - the number sector 2 opens with
    sectorDirector.plan = [sectorDirector.plan[0]];
    expect(step(500, 0).sectorCleared).not.toBeNull();
    expect(sectorDirector.admittedGroup).toBe(0);

    // The game never has invaders alive here (a clear needs an empty board
    // and the breather spawns nothing); the step is given a full one anyway
    const startMs = 500 + SECTORS.breatherMs;
    const opened = step(startMs, FULL);
    expect(opened.sectorStarted).toBe(2);
    expect(opened.spawns).toHaveLength(0);
    expect(step(startMs + 16, FULL - 1).spawns.map((s) => s.id)).toEqual(['enemy-1']);
  });
});

describe('sectorDirector: sector clear', () => {
  it('is not cleared while spawns remain, even with an empty board', () => {
    const game = makeGame();
    for (let i = 0; i < 300; i++) {
      const result = game.frame();
      game.alive = 0; // every invader shot at once
      expect(result.sectorCleared).toBeNull();
      if (sectorDirector.nextIndex >= sectorDirector.plan.length) break;
    }
    expect(sectorDirector.nextIndex).toBeLessThan(sectorDirector.plan.length);
  });

  it('is not cleared while an invader is still alive', () => {
    const game = makeGame();
    game.until(() => sectorDirector.nextIndex >= sectorDirector.plan.length);
    game.alive = 1;
    for (let i = 0; i < 500; i++) expect(game.frame().sectorCleared).toBeNull();
  });

  it('is cleared once, on the first frame with everything spawned and nothing alive', () => {
    const game = makeGame();
    game.until(() => sectorDirector.nextIndex >= sectorDirector.plan.length);

    // The frame that released the last invader is not a clear, whatever `alive` says
    expect(game.alive).toBe(8);
    game.alive = 0;
    const cleared = game.frame();
    expect(cleared.sectorCleared).toEqual({ sector: 1, bonus: 500, perfect: true });
    expect(cleared.spawns).toHaveLength(0);
    expect(cleared.sectorStarted).toBeNull();

    // Not announced again during the breather
    for (let i = 0; i < 50; i++) expect(game.frame()).toBe(IDLE_STEP);
  });

  it('the last spawn and the clear never share a frame', () => {
    step(0);
    sectorDirector.plan = [sectorDirector.plan[0], entry(1000, 1)];
    const last = step(1000, 0);
    expect(last.spawns).toHaveLength(1);
    expect(last.sectorCleared).toBeNull();
    expect(step(1016, 0).sectorCleared).not.toBeNull();
  });
});

describe('sectorDirector: clean bonus', () => {
  it('pays 500 x n for a sector nothing escaped from', () => {
    const game = makeGame();
    expect(game.clearSector().sectorCleared).toEqual({ sector: 1, bonus: 500, perfect: true });
    expect(game.clearSector().sectorCleared).toEqual({ sector: 2, bonus: 1000, perfect: true });
    expect(game.clearSector().sectorCleared).toEqual({ sector: 3, bonus: 1500, perfect: true });
  });

  it('pays nothing when an invader escaped during the sector', () => {
    const game = makeGame();
    expect(game.clearSector(1).sectorCleared).toEqual({ sector: 1, bonus: 0, perfect: false });
  });

  it('judges each sector on its own escapes', () => {
    const game = makeGame();
    expect(game.clearSector(2).sectorCleared?.perfect).toBe(false);
    // Those two leaks are history: a clean sector 2 still earns its bonus
    expect(game.escapes).toBe(2);
    expect(game.clearSector().sectorCleared).toEqual({ sector: 2, bonus: 1000, perfect: true });
    expect(game.clearSector(1).sectorCleared).toEqual({ sector: 3, bonus: 0, perfect: false });
  });

  it('an escape during the breather counts against no sector', () => {
    const game = makeGame();
    game.clearSector();
    game.escapes += 1; // cannot really happen (the board is empty), but must not matter
    expect(game.clearSector().sectorCleared).toEqual({ sector: 2, bonus: 1000, perfect: true });
  });
});

describe('sectorDirector: breather and the next sector', () => {
  it('nothing spawns for breatherMs of game time, then the next sector opens at once', () => {
    const game = makeGame();
    game.clearSector();
    const clearedAt = game.now;

    const next = game.until((result) => result !== IDLE_STEP);
    expect(next.sectorStarted).toBe(2);
    expect(next.spawns.map((s) => s.id)).toEqual(['enemy-8']);
    expect(game.now - clearedAt).toBeGreaterThanOrEqual(SECTORS.breatherMs);
    expect(game.now - clearedAt).toBeLessThan(SECTORS.breatherMs + FRAME);
  });

  it('a pause during the breather does not shorten or restart it', () => {
    const game = makeGame();
    game.clearSector();
    const clearedAt = game.now;

    // Frozen clock: however many frames pass, the breather is no nearer its end
    for (let i = 0; i < 500; i++) expect(step(clearedAt + 1000)).toBe(IDLE_STEP);

    expect(step(clearedAt + SECTORS.breatherMs - 1)).toBe(IDLE_STEP);
    expect(step(clearedAt + SECTORS.breatherMs).sectorStarted).toBe(2);
  });

  it('sector 2 has 10 invaders at the shorter interval and its own speeds', () => {
    const game = makeGame();
    game.clearSector();
    const opened = game.until((result) => result.sectorStarted !== null);
    const startedAt = game.now;
    const params = getSectorParams(2);

    expect(sectorDirector.sector).toBe(2);
    expect(sectorDirector.plan).toHaveLength(10);
    expect(opened.spawns[0].approachSpeed).toBeCloseTo(4.24);
    expect(opened.spawns[0].attackSpeed).toBeCloseTo(15.6);

    expect(step(startedAt + params.spawnIntervalMs - 1, 1).spawns).toHaveLength(0);
    expect(step(startedAt + params.spawnIntervalMs, 1).spawns).toHaveLength(1);
  });

  it('sector numbers go up by one each time', () => {
    const game = makeGame();
    const started: number[] = [];
    for (let i = 0; i < 200000 && started.length < 6; i++) {
      const result = game.frame();
      if (result.sectorStarted !== null) started.push(result.sectorStarted);
      game.alive = 0;
    }
    expect(started).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('invader ids stay unique across sectors', () => {
    const game = makeGame();
    for (let i = 0; i < 5; i++) game.clearSector();

    const expected = 8 + 10 + 12 + 14 + 16;
    expect(game.ids).toHaveLength(expected);
    expect(new Set(game.ids).size).toBe(expected);
    expect(game.ids[0]).toBe('enemy-0');
    expect(game.ids[expected - 1]).toBe(`enemy-${expected - 1}`);
    expect(sectorDirector.spawned).toBe(expected);
  });
});

describe('sectorDirector: banner timing', () => {
  it('the start banner expires once, introMs of game time after the sector starts', () => {
    step(16);

    expect(step(16 + SECTORS.introMs - 1, 1).bannerExpired).toBe(false);
    expect(step(16 + SECTORS.introMs, 1).bannerExpired).toBe(true);
    expect(step(16 + SECTORS.introMs + 16, 1)).toBe(IDLE_STEP);
  });

  it('a clear banner is not taken down by a leftover intro timer', () => {
    step(0);
    // A one-invader sector, shot before the intro is over
    sectorDirector.plan = [sectorDirector.plan[0]];
    const cleared = step(500, 0);
    expect(cleared.sectorCleared).not.toBeNull();
    expect(cleared.bannerExpired).toBe(false);

    for (let t = 516; t < 500 + SECTORS.breatherMs; t += FRAME) {
      expect(step(t)).toBe(IDLE_STEP);
    }
  });

  it('a clear on the frame the intro runs out reports the clear, not an expiry', () => {
    step(0);
    sectorDirector.plan = [sectorDirector.plan[0]];
    // First frame at or past introMs is also the frame the board is found empty
    const cleared = step(SECTORS.introMs + 400, 0);
    expect(cleared.sectorCleared).not.toBeNull();
    expect(cleared.bannerExpired).toBe(false);
    expect(sectorDirector.bannerEndMs).toBeNull();
  });

  it('every sector start re-arms the intro timer', () => {
    const game = makeGame();
    game.clearSector();
    game.until((result) => result.sectorStarted === 2);
    const startedAt = game.now;

    expect(step(startedAt + SECTORS.introMs - 1, 1).bannerExpired).toBe(false);
    expect(step(startedAt + SECTORS.introMs, 1).bannerExpired).toBe(true);
  });
});

describe('sectorDirector: corridor changes mid-sector', () => {
  /** Jump straight to the start of `sector` at `nowMs` (as if the earlier ones were cleared). */
  function openSector(sector: number, nowMs: number, corridor: Corridor): void {
    sectorDirector.sector = sector - 1;
    sectorDirector.breatherEndMs = nowMs;
    expect(stepSectorDirector(nowMs, 0, 0, corridor, rng).sectorStarted).toBe(sector);
  }

  it('re-plans what is left when the corridor gets narrower', () => {
    const wide: Corridor = { boundsWidth: 20, shipWidth: 3, invaderWidth: 1.82 };
    const narrow: Corridor = { boundsWidth: 6.4, shipWidth: 3, invaderWidth: 1.82 };
    const needed = 3 + 2 * SECTORS.gapMargin;

    for (let seed = 0; seed < 40; seed++) {
      resetSectorDirector();
      rng = seeded(seed);
      openSector(10, 1000, wide);
      const total = sectorDirector.plan.length;
      const released = sectorDirector.nextIndex;

      // The phone is turned to portrait before the next spawn
      const result = stepSectorDirector(1016, released, 0, narrow, rng);
      expect(result.spawns).toHaveLength(0);

      // Still the same number of invaders to come, none of them already due
      expect(sectorDirector.plan).toHaveLength(total);
      expect(sectorDirector.nextIndex).toBe(released);
      const rest = sectorDirector.plan.slice(released);
      expect(rest[0].atMs + sectorDirector.sectorStartMs).toBeGreaterThan(1016);

      // And every group in it leaves room in the narrow corridor
      let i = 0;
      while (i < rest.length) {
        const group = rest.slice(i, i + rest[i].groupSize);
        if (group.length > 1) {
          const xs = group.map((e) => e.xFrac * narrow.boundsWidth);
          const blocked = xs
            .map((x) => [Math.max(0, x - 0.91), Math.min(narrow.boundsWidth, x + 0.91)])
            .sort((a, b) => a[0] - b[0]);
          let best = 0;
          let cursor = 0;
          for (const [lo, hi] of blocked) {
            best = Math.max(best, lo - cursor);
            cursor = Math.max(cursor, hi);
          }
          best = Math.max(best, narrow.boundsWidth - cursor);
          expect(best).toBeGreaterThanOrEqual(needed - 1e-9);
        }
        i += group.length;
      }
    }
  });

  it('leaves the plan alone when the corridor stays the same or gets wider', () => {
    const narrow: Corridor = { boundsWidth: 6.4, shipWidth: 1, invaderWidth: 1.82 };
    const wide: Corridor = { boundsWidth: 20, shipWidth: 1, invaderWidth: 1.82 };
    openSector(10, 1000, narrow);
    const plan = [...sectorDirector.plan];

    stepSectorDirector(1016, 1, 0, narrow, rng);
    stepSectorDirector(1032, 1, 0, wide, rng);
    expect(sectorDirector.plan).toEqual(plan);
  });
});

describe('sectorDirector: reset', () => {
  it('returns to sector 1 with enemy-0 and an immediate spawn', () => {
    const game = makeGame();
    game.clearSector(1);
    game.clearSector();
    game.until((result) => result.sectorStarted === 3);
    expect(sectorDirector.sector).toBe(3);
    expect(sectorDirector.spawned).toBeGreaterThan(18);

    resetSectorDirector();

    expect(sectorDirector.sector).toBe(0);
    expect(sectorDirector.plan).toEqual([]);
    expect(sectorDirector.nextIndex).toBe(0);
    expect(sectorDirector.spawned).toBe(0);
    expect(sectorDirector.offsetMs).toBe(0);
    expect(sectorDirector.breatherEndMs).toBeNull();
    expect(sectorDirector.bannerEndMs).toBeNull();
    expect(sectorDirector.escapesAtSectorStart).toBe(0);

    // The new run's clock starts again from zero
    const first = step(16);
    expect(first.sectorStarted).toBe(1);
    expect(first.spawns.map((s) => s.id)).toEqual(['enemy-0']);
    expect(sectorDirector.plan).toHaveLength(8);
  });

  it('a reset during a breather or a cap wait leaves nothing behind', () => {
    step(16);
    step(16 + INTERVAL, SECTORS.maxConcurrent); // waiting for room
    expect(sectorDirector.waitingForRoom).toBe(true);
    resetSectorDirector();
    expect(sectorDirector.waitingForRoom).toBe(false);

    const game = makeGame();
    game.clearSector(); // now in the breather
    expect(sectorDirector.breatherEndMs).not.toBeNull();
    resetSectorDirector();
    expect(step(16).sectorStarted).toBe(1);
  });
});
