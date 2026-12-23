import { describe, expect, it } from 'vitest';
import { GAME_CONFIG } from '../config';
import {
  FORMATION_KINDS,
  FORMATIONS,
  fitFormation,
  getSectorParams,
  largestFreeGap,
  pickInvaderType,
  planSector,
  requiredGap,
  type Corridor,
  type SpawnPlanEntry,
} from './sectorPlan';

const { SECTORS } = GAME_CONFIG;

/** Small seeded generator (mulberry32) so a failing case can be replayed. */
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

const INVADER_WIDTH = 1.82; // widest regular invader (invader3)
const DESKTOP: Corridor = { boundsWidth: 20, shipWidth: 1, invaderWidth: INVADER_WIDTH };

/**
 * Entries closer together than the shortest normal interval came from one
 * formation. Checked here independently of how the planner groups them.
 */
function clusters(plan: SpawnPlanEntry[]): SpawnPlanEntry[][] {
  const out: SpawnPlanEntry[][] = [];
  for (const entry of plan) {
    const current = out[out.length - 1];
    const last = current?.[current.length - 1];
    if (last && entry.atMs - last.atMs < SECTORS.minSpawnIntervalMs) current.push(entry);
    else out.push([entry]);
  }
  return out;
}

/** Widest stretch of the corridor no invader of the group covers (world units). */
function freeGap(group: SpawnPlanEntry[], corridor: Corridor): number {
  const half = corridor.invaderWidth / 2;
  const blocked = group
    .map((e) => e.xFrac * corridor.boundsWidth)
    .map((x) => [Math.max(0, x - half), Math.min(corridor.boundsWidth, x + half)])
    .sort((a, b) => a[0] - b[0]);
  let best = 0;
  let cursor = 0;
  for (const [lo, hi] of blocked) {
    best = Math.max(best, lo - cursor);
    cursor = Math.max(cursor, hi);
  }
  return Math.max(best, corridor.boundsWidth - cursor);
}

describe('getSectorParams', () => {
  it('sector 1 is the game as it was: 8 singles, 1500 ms apart, speeds 4 and 15', () => {
    expect(getSectorParams(1)).toEqual({
      sector: 1,
      enemyCount: 8,
      spawnIntervalMs: GAME_CONFIG.ENEMY_SPAWN_INTERVAL,
      approachSpeed: GAME_CONFIG.ENEMY_APPROACH_SPEED,
      attackSpeed: GAME_CONFIG.ENEMY_ATTACK_SPEED,
      formationChance: 0,
    });
    expect(GAME_CONFIG.ENEMY_SPAWN_INTERVAL).toBe(1500);
    expect(GAME_CONFIG.ENEMY_APPROACH_SPEED).toBe(4);
    expect(GAME_CONFIG.ENEMY_ATTACK_SPEED).toBe(15);
  });

  it('sector 2 has 10 invaders at a shorter interval and a little more speed', () => {
    const p = getSectorParams(2);
    expect(p.enemyCount).toBe(10);
    expect(p.spawnIntervalMs).toBeCloseTo(1380);
    expect(p.approachSpeed).toBeCloseTo(4.24);
    expect(p.attackSpeed).toBeCloseTo(15.6);
    expect(p.formationChance).toBe(0);
  });

  it('gets harder monotonically and respects every cap', () => {
    let prev = getSectorParams(1);
    for (let n = 2; n <= 80; n++) {
      const p = getSectorParams(n);
      expect(p.enemyCount).toBeGreaterThanOrEqual(prev.enemyCount);
      expect(p.spawnIntervalMs).toBeLessThanOrEqual(prev.spawnIntervalMs);
      expect(p.approachSpeed).toBeGreaterThanOrEqual(prev.approachSpeed);
      expect(p.attackSpeed).toBeGreaterThanOrEqual(prev.attackSpeed);
      expect(p.formationChance).toBeGreaterThanOrEqual(prev.formationChance);

      expect(p.enemyCount).toBeLessThanOrEqual(SECTORS.maxEnemies);
      expect(p.spawnIntervalMs).toBeGreaterThanOrEqual(SECTORS.minSpawnIntervalMs);
      expect(p.approachSpeed).toBeLessThanOrEqual(
        GAME_CONFIG.ENEMY_APPROACH_SPEED * SECTORS.maxApproachScale + 1e-9
      );
      expect(p.attackSpeed).toBeLessThanOrEqual(
        GAME_CONFIG.ENEMY_ATTACK_SPEED * SECTORS.maxAttackScale + 1e-9
      );
      expect(p.formationChance).toBeLessThanOrEqual(SECTORS.maxFormationChance);
      prev = p;
    }
  });

  it('reaches each cap and then stays there', () => {
    const late = getSectorParams(80);
    expect(late.enemyCount).toBe(30);
    expect(late.spawnIntervalMs).toBe(600);
    expect(late.approachSpeed).toBeCloseTo(7);
    expect(late.attackSpeed).toBeCloseTo(21);
    expect(late.formationChance).toBe(0.6);
    // The count cap lands exactly on sector 12 (8 + 11 x 2 = 30)
    expect(getSectorParams(11).enemyCount).toBe(28);
    expect(getSectorParams(12).enemyCount).toBe(30);
    expect(getSectorParams(13).enemyCount).toBe(30);
  });

  it('formations start in sector 3 at 20% and gain 10 points a sector up to 60%', () => {
    expect(getSectorParams(1).formationChance).toBe(0);
    expect(getSectorParams(2).formationChance).toBe(0);
    expect(getSectorParams(3).formationChance).toBeCloseTo(0.2);
    expect(getSectorParams(4).formationChance).toBeCloseTo(0.3);
    expect(getSectorParams(7).formationChance).toBeCloseTo(0.6);
    expect(getSectorParams(8).formationChance).toBeCloseTo(0.6);
  });

  it('treats a nonsense sector number as sector 1', () => {
    expect(getSectorParams(0)).toEqual(getSectorParams(1));
    expect(getSectorParams(-3)).toEqual(getSectorParams(1));
    expect(getSectorParams(Number.NaN)).toEqual(getSectorParams(1));
  });
});

describe('pickInvaderType', () => {
  const share = (sector: number, samples = 30000) => {
    const rng = seeded(sector * 101);
    const counts: Record<string, number> = {};
    for (let i = 0; i < samples; i++) {
      const type = pickInvaderType(sector, rng);
      counts[type] = (counts[type] ?? 0) + 1;
    }
    return (type: string) => (counts[type] ?? 0) / samples;
  };

  it.each([
    [1, { invader5: 0.6, invader1: 0.3, invader3: 0.1 }],
    [2, { invader5: 0.6, invader1: 0.3, invader3: 0.1 }],
    [3, { invader5: 0.4, invader1: 0.35, invader3: 0.25 }],
    [5, { invader5: 0.4, invader1: 0.35, invader3: 0.25 }],
    [6, { invader5: 0.25, invader1: 0.35, invader3: 0.4 }],
    [20, { invader5: 0.25, invader1: 0.35, invader3: 0.4 }],
  ])('sector %i follows its weights', (sector, expected) => {
    const got = share(sector);
    for (const [type, fraction] of Object.entries(expected)) {
      expect(Math.abs(got(type) - fraction)).toBeLessThan(0.02);
    }
  });

  it('never picks the boss', () => {
    for (const sector of [1, 4, 9]) {
      expect(share(sector, 5000)('boss')).toBe(0);
    }
  });

  it('covers both ends of the rng range', () => {
    expect(pickInvaderType(1, () => 0)).toBe('invader1');
    expect(pickInvaderType(1, () => 0.999999)).toBe('invader5');
  });
});

describe('formations', () => {
  it('provides row, column, wedge and flanks', () => {
    expect([...FORMATION_KINDS].sort()).toEqual(['column', 'flanks', 'row', 'wedge']);
  });

  it('every slot is inside the corridor and never early', () => {
    for (const kind of FORMATION_KINDS) {
      const def = FORMATIONS[kind];
      for (let size = def.minSize; size <= def.maxSize; size++) {
        const slots = def.build(size, seeded(size * 7 + kind.length));
        expect(slots).toHaveLength(size);
        for (const slot of slots) {
          expect(slot.xFrac).toBeGreaterThanOrEqual(0);
          expect(slot.xFrac).toBeLessThanOrEqual(1);
          expect(slot.yFrac).toBeGreaterThanOrEqual(0);
          expect(slot.yFrac).toBeLessThanOrEqual(1);
          expect(slot.delayMs).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it('row: 3-4 arriving together at one height with one lane left open', () => {
    expect(FORMATIONS.row.minSize).toBe(3);
    expect(FORMATIONS.row.maxSize).toBe(4);
    for (const size of [3, 4]) {
      const slots = FORMATIONS.row.build(size, seeded(size));
      expect(new Set(slots.map((s) => s.delayMs))).toEqual(new Set([0]));
      expect(new Set(slots.map((s) => s.yFrac)).size).toBe(1);
      // size + 1 evenly spaced lanes, one of them empty
      const lanes = slots.map((s) => Math.round(s.xFrac * (size + 1) - 0.5));
      expect(new Set(lanes).size).toBe(size);
      for (const lane of lanes) {
        expect(lane).toBeGreaterThanOrEqual(0);
        expect(lane).toBeLessThanOrEqual(size);
      }
    }
  });

  it('column: 3 in the same lane, 400 ms apart', () => {
    expect(FORMATIONS.column.minSize).toBe(3);
    expect(FORMATIONS.column.maxSize).toBe(3);
    const slots = FORMATIONS.column.build(3, seeded(5));
    expect(new Set(slots.map((s) => s.xFrac)).size).toBe(1);
    expect(new Set(slots.map((s) => s.yFrac)).size).toBe(1);
    expect(slots.map((s) => s.delayMs)).toEqual([0, 400, 800]);
  });

  it('wedge: a V of 3-5 with the point first', () => {
    expect(FORMATIONS.wedge.minSize).toBe(3);
    expect(FORMATIONS.wedge.maxSize).toBe(5);
    const slots = FORMATIONS.wedge.build(5, seeded(9));
    const [point, ...wings] = slots;
    expect(point.delayMs).toBe(0);
    for (const wing of wings) expect(wing.delayMs).toBeGreaterThan(0);
    // Wings sit on both sides of the point, further out the later they arrive
    const offsets = wings.map((w) => w.xFrac - point.xFrac);
    expect(offsets.filter((o) => o < 0)).toHaveLength(2);
    expect(offsets.filter((o) => o > 0)).toHaveLength(2);
    const byDelay = [...wings].sort((a, b) => a.delayMs - b.delayMs);
    expect(Math.abs(byDelay[3].xFrac - point.xFrac)).toBeGreaterThan(
      Math.abs(byDelay[0].xFrac - point.xFrac)
    );
  });

  it('flanks: two on the left edge and two on the right, together', () => {
    expect(FORMATIONS.flanks.minSize).toBe(4);
    expect(FORMATIONS.flanks.maxSize).toBe(4);
    const slots = FORMATIONS.flanks.build(4, seeded(3));
    expect(slots.filter((s) => s.xFrac === 0)).toHaveLength(2);
    expect(slots.filter((s) => s.xFrac === 1)).toHaveLength(2);
    expect(new Set(slots.map((s) => s.delayMs))).toEqual(new Set([0]));
    // The two on a side are at different heights
    const left = slots.filter((s) => s.xFrac === 0).map((s) => s.yFrac);
    expect(left[0]).not.toBe(left[1]);
  });
});

describe('gap guarantee', () => {
  it('needs the ship width plus a margin on each side', () => {
    expect(requiredGap({ boundsWidth: 10, shipWidth: 3, invaderWidth: INVADER_WIDTH })).toBeCloseTo(
      3 + 2 * SECTORS.gapMargin
    );
  });

  it('measures the widest free stretch inside the corridor', () => {
    const corridor: Corridor = { boundsWidth: 10, shipWidth: 1, invaderWidth: 2 };
    expect(largestFreeGap([], corridor)).toBe(10);
    // One invader in the middle blocks 4..6
    expect(largestFreeGap([0.5], corridor)).toBeCloseTo(4);
    // At the left edge only 0..1 is blocked (the rest of it is outside)
    expect(largestFreeGap([0], corridor)).toBeCloseTo(9);
    // Blocked 1..3 and 7..9: the middle 3..7 is the widest
    expect(largestFreeGap([0.2, 0.8], corridor)).toBeCloseTo(4);
    // Overlapping invaders merge into one blocked stretch (2..5)
    expect(largestFreeGap([0.3, 0.4], corridor)).toBeCloseTo(5);
  });

  it('leaves a formation alone when it already leaves room', () => {
    const slots = FORMATIONS.row.build(4, seeded(1));
    expect(fitFormation(slots, DESKTOP)).toEqual(slots);
  });

  it('thins out a formation that would wall off a narrow corridor', () => {
    const narrow: Corridor = { boundsWidth: 6.4, shipWidth: 3, invaderWidth: INVADER_WIDTH };
    const wall = [0.1, 0.35, 0.65, 0.9].map((xFrac) => ({ xFrac, yFrac: 0.5, delayMs: 0 }));
    const fitted = fitFormation(wall, narrow);
    expect(fitted.length).toBeGreaterThanOrEqual(1);
    expect(fitted.length).toBeLessThan(wall.length);
    // What is left is taken from the original, in its original order
    expect(wall).toEqual(expect.arrayContaining([...fitted]));
    if (fitted.length > 1) {
      expect(largestFreeGap(fitted.map((s) => s.xFrac), narrow)).toBeGreaterThanOrEqual(
        requiredGap(narrow)
      );
    }
  });

  it('falls back to a single invader when nothing else fits', () => {
    // 4 units wide, ship 3: needs 4.2 free, which no pair of invaders can leave
    const hopeless: Corridor = { boundsWidth: 4, shipWidth: 3, invaderWidth: INVADER_WIDTH };
    const slots = FORMATIONS.row.build(4, seeded(2));
    const fitted = fitFormation(slots, hopeless);
    expect(fitted).toHaveLength(1);
    expect(fitted[0]).toBe(slots[0]); // the lead slot survives
  });

  it('holds across 200 seeded sectors for every corridor / ship width', () => {
    for (const boundsWidth of [6.4, 10, 20]) {
      for (const shipWidth of [1, 3]) {
        const corridor: Corridor = { boundsWidth, shipWidth, invaderWidth: INVADER_WIDTH };
        const needed = requiredGap(corridor);
        let groups = 0;

        for (let i = 0; i < 200; i++) {
          const sector = 3 + (i % 12); // 3..14: every formation chance
          const plan = planSector({ sector, corridor, rng: seeded(i * 7919 + boundsWidth * 10 + shipWidth) });
          expect(plan).toHaveLength(getSectorParams(sector).enemyCount);

          for (const group of clusters(plan)) {
            if (group.length < 2) continue; // a lone invader can always be sidestepped
            groups++;
            expect(
              freeGap(group, corridor),
              `width ${boundsWidth}, ship ${shipWidth}, sector ${sector}, seed #${i}`
            ).toBeGreaterThanOrEqual(needed - 1e-9);
          }
        }

        // Not vacuous: formations really were planned at this size
        expect(groups, `width ${boundsWidth}, ship ${shipWidth}`).toBeGreaterThan(20);
      }
    }
  });
});

describe('planSector', () => {
  it('sector 1: eight single invaders, first at once, then every 1500 ms', () => {
    const plan = planSector({ sector: 1, corridor: DESKTOP, rng: seeded(1) });
    expect(plan.map((e) => e.atMs)).toEqual([0, 1500, 3000, 4500, 6000, 7500, 9000, 10500]);
    for (const entry of plan) expect(entry.groupSize).toBe(1);
    expect(new Set(plan.map((e) => e.group)).size).toBe(8);
  });

  it('single invaders go anywhere in the corridor, as before', () => {
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < 100; i++) {
      for (const entry of planSector({ sector: 1, corridor: DESKTOP, rng: seeded(i) })) {
        xs.push(entry.xFrac);
        ys.push(entry.yFrac);
      }
    }
    for (const v of [...xs, ...ys]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    // Spread over the whole range, not bunched into lanes
    expect(Math.min(...xs)).toBeLessThan(0.05);
    expect(Math.max(...xs)).toBeGreaterThan(0.95);
    expect(Math.min(...ys)).toBeLessThan(0.05);
    expect(Math.max(...ys)).toBeGreaterThan(0.95);
    expect(new Set(xs).size).toBeGreaterThan(700);
  });

  it('single invaders ignore the corridor width (a phone plays sector 1 the same way)', () => {
    const narrow: Corridor = { boundsWidth: 6.4, shipWidth: 3, invaderWidth: INVADER_WIDTH };
    expect(planSector({ sector: 2, corridor: narrow, rng: seeded(4) })).toEqual(
      planSector({ sector: 2, corridor: DESKTOP, rng: seeded(4) })
    );
  });

  it('no formation before sector 3', () => {
    for (let i = 0; i < 100; i++) {
      for (const sector of [1, 2]) {
        const plan = planSector({ sector, corridor: DESKTOP, rng: seeded(i) });
        expect(plan.every((e) => e.groupSize === 1)).toBe(true);
        expect(clusters(plan).every((c) => c.length === 1)).toBe(true);
      }
    }
  });

  it('plans formations from sector 3 on', () => {
    let formations = 0;
    for (let i = 0; i < 50; i++) {
      const plan = planSector({ sector: 3, corridor: DESKTOP, rng: seeded(i) });
      formations += clusters(plan).filter((c) => c.length > 1).length;
    }
    expect(formations).toBeGreaterThan(0);
  });

  it('has exactly the sector count, sorted by time, starting at once', () => {
    for (let sector = 1; sector <= 20; sector++) {
      for (let seed = 0; seed < 20; seed++) {
        const plan = planSector({ sector, corridor: DESKTOP, rng: seeded(sector * 100 + seed) });
        expect(plan).toHaveLength(getSectorParams(sector).enemyCount);
        expect(plan[0].atMs).toBe(0);
        for (let i = 1; i < plan.length; i++) {
          expect(plan[i].atMs).toBeGreaterThanOrEqual(plan[i - 1].atMs);
        }
      }
    }
  });

  it('groups are contiguous and carry their own size', () => {
    for (let seed = 0; seed < 50; seed++) {
      const plan = planSector({ sector: 9, corridor: DESKTOP, rng: seeded(seed) });
      let i = 0;
      let lastGroup = -1;
      while (i < plan.length) {
        const { group, groupSize } = plan[i];
        expect(group).toBeGreaterThan(lastGroup);
        expect(groupSize).toBeLessThanOrEqual(SECTORS.maxConcurrent);
        for (let k = 0; k < groupSize; k++) {
          expect(plan[i + k].group).toBe(group);
          expect(plan[i + k].groupSize).toBe(groupSize);
        }
        lastGroup = group;
        i += groupSize;
      }
      expect(i).toBe(plan.length);
    }
  });

  it('after a formation the next spawn waits one normal interval', () => {
    const interval = getSectorParams(9).spawnIntervalMs;
    let checked = 0;
    for (let seed = 0; seed < 50; seed++) {
      const groups = clusters(planSector({ sector: 9, corridor: DESKTOP, rng: seeded(seed) }));
      for (let g = 1; g < groups.length; g++) {
        const prev = groups[g - 1];
        const gap = groups[g][0].atMs - prev[prev.length - 1].atMs;
        expect(gap).toBeCloseTo(interval);
        if (prev.length > 1) checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('is deterministic for a seeded rng', () => {
    for (const sector of [1, 4, 12]) {
      const a = planSector({ sector, corridor: DESKTOP, rng: seeded(42) });
      const b = planSector({ sector, corridor: DESKTOP, rng: seeded(42) });
      const c = planSector({ sector, corridor: DESKTOP, rng: seeded(43) });
      expect(a).toEqual(b);
      expect(a).not.toEqual(c);
    }
  });

  it('only uses regular invaders', () => {
    for (let seed = 0; seed < 30; seed++) {
      for (const entry of planSector({ sector: 10, corridor: DESKTOP, rng: seeded(seed) })) {
        expect(['invader1', 'invader3', 'invader5']).toContain(entry.invaderType);
      }
    }
  });

  it('can plan just the rest of a sector', () => {
    const plan = planSector({ sector: 9, corridor: DESKTOP, rng: seeded(8), count: 5 });
    expect(plan).toHaveLength(5);
    expect(plan[0].atMs).toBe(0);
  });
});
