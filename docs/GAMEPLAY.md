# Gameplay and tuning

The rules of the game, and where every number behind them lives. All values are in `GAME_CONFIG` (`src/config/gameConfig.ts`) unless a different file is named. For how the code is organised see [ARCHITECTURE.md](ARCHITECTURE.md).

## The field

You fly a ship at the front of the screen, seen from behind and above. Invaders appear far away and come toward you.

- **Lanes.** An invader keeps the x and y it spawned at and only moves in depth: a slow approach, then a fast dive once it is close. Enemy bolts follow the same rule. Whatever is coming, leaving its lane avoids it.
- **Play area.** On a wide screen the field is 20 units across. On a portrait phone it narrows to about 6.4, so the ship never leaves the screen (`PlayAreaManager`).

| Value | Setting | Default |
|---|---|---|
| Ship speed | `PLAYER_SPEED` | 12 units/s |
| Lives | `PLAYER_START_LIVES` | 3 |
| Invulnerability after a hit | `PLAYER_INVULN_MS` | 1500 ms |
| Shot speed / time between shots | `BULLET_SPEED` / `PLAYER_FIRE_RATE` | 40 units/s / 120 ms |
| Invader approach / dive speed (sector 1) | `ENEMY_APPROACH_SPEED` / `ENEMY_ATTACK_SPEED` | 4 / 15 units/s |
| Where an invader starts its dive | `ENEMY_ATTACK_TRIGGER_Z` | z = −12 |

Per-ship hitboxes are in `shipConfigs.ts` and per-invader hitboxes in `enemyConfigs.ts`. Ships differ only in looks and hitbox size today.

A ship's entry in `shipConfigs.ts` can also adjust how its model is drawn, for downloads whose materials do not suit this scene:

| Setting | What it does |
|---|---|
| `glow` | How strongly the model's own glow map shows (1 = as authored). Starship ships with a full-strength glow over the whole hull, so it is turned down to 0.12. |
| `metalness` | 0 = painted, 1 = mirror. A fully metallic hull shows only a reflection, which from behind is one white stripe. Starship uses 0.4. |

## Barrel roll

Double-tap left or right (or double-flick the touch stick). The ship rolls and shifts 4 units sideways over 0.6 s, and is untouchable for the whole roll: invaders and bolts pass through it. Settings are in `BARREL_ROLL`.

There is no cooldown. A roll that carries you through an invader does not destroy it; the invader goes on to leak past, which ends your streak.

## Sectors

A run is a series of numbered sectors. Each has a fixed number of invaders. When the last one is gone, you get **SECTOR CLEAR**, a short breather, then the next sector.

| What changes | Rule | Setting in `SECTORS` |
|---|---|---|
| Invaders | 8 in sector 1, +2 per sector, at most 30 | `baseEnemies`, `enemiesPerSector`, `maxEnemies` |
| Time between spawns | 1.5 s, ×0.92 per sector, never under 0.6 s | `spawnIntervalDecay`, `minSpawnIntervalMs` |
| Approach speed | +6% per sector, up to ×1.75 | `approachGrowth`, `maxApproachScale` |
| Dive speed | +4% per sector, up to ×1.4 | `attackGrowth`, `maxAttackScale` |
| Formations | none before sector 3, then 20% of spawns, +10% per sector, up to 60% | `formationsFromSector`, `baseFormationChance`, `formationChanceGrowth`, `maxFormationChance` |
| Breather | 3 s | `breatherMs` |
| Invaders alive at once | at most 14; a spawn that does not fit waits | `maxConcurrent` |

**Formations** are small groups in place of a single invader: a **row** with one lane left open, a **column** in one lane, a **wedge** with the point first, and **flanks** on both edges. They are only about where and when invaders appear. A group always leaves a gap at least as wide as your ship plus a margin (`gapMargin`); on a narrow screen the group is thinned out until it does.

**Perfect bonus.** Clear sector *n* with no invader getting past and you earn 500 × *n* (`cleanBonusPerSector`). Being hit does not cost you the bonus, and the streak multiplier does not apply to it.

**Invader mix.** `SECTORS.mix` weights which invader model each spawn uses, by sector: smaller ones early, wider ones later. These are starting values. The boss model exists but is never spawned.

## Scoring

An invader is worth 100 points (`POINTS_PER_ENEMY`) times your multiplier.

- **Streak.** Consecutive kills. It ends when an invader gets past you or the ship is hit. It never times out.
- **Multiplier.** One step up for every 4 kills in a row (`SCORING.killsPerTier`), capped at ×8 (`maxMultiplier`): the 4th kill pays ×2, the 8th ×3, and so on. The HUD shows it from ×2, and kill explosions rise in pitch with it.
- **Intercept.** Shooting an invader that has already started its dive pays double on top (`interceptMultiplier`).

The game-over screen shows kills, best streak and the sector reached. Nothing is saved between runs yet.

## Enemy fire

Invaders shoot back. The design goal is that a bolt is always seen coming and always avoidable.

1. **One at a time.** On a steady cadence one invader is chosen to fire. There are no bursts, and one invader never fires twice within its cooldown.
2. **Telegraph.** The chosen invader glows amber for half a second first. Shoot it during the glow and the shot never happens.
3. **The bolt.** A slow amber orb with a tail travels straight down that invader's lane.
4. **Landing ring.** A thin glowing ring on your own plane marks where the bolt will cross. It starts faint and wide and tightens as the bolt arrives, and it casts the bolt's amber light onto the ship, so a ship sitting in that lane visibly warms up.

A bolt that reaches the ship costs a life and ends your streak, the same as being rammed. A barrel roll passes through it.

| Value | Setting in `ENEMY_FIRE` | Default |
|---|---|---|
| Bolt speed | `boltSpeed` | 12 units/s (your shots: 40) |
| Quiet time at the start of a run | `firstShotDelayMs` | 3.5 s |
| Time between shots | `intervalMs`, `intervalDecay`, `minIntervalMs` | 3.2 s, ×0.9 per sector, never under 1.3 s |
| Cooldown per invader | `invaderCooldownMs` | 5 s |
| Telegraph | `telegraphMs` | 0.5 s |
| Who may fire | `minZ`, `maxZ` | approaching invaders between z = −40 and −18 |
| Bolts in flight | `maxActive` | 4 |
| Where a missed bolt is removed | `despawnZ` | just behind the ship (z = 4.5), so it never flies up to the camera |
| Hitbox / drawn size | `boltSize`, `boltRadius` | 0.5 × 0.5 × 0.9 / 0.4 |
| Ring | `markerRadius`, `markerWidth`, `markerGlow`, `markerBoost` | radius 0.75, line 0.04 wide, glow 0.3 either side, line brightness 2.6 |
| Ring light | `markerLights`, `markerLightIntensity`, `markerLightDistance`, `markerLightRange` | 2 lights, up to 9, reaching 7 units, from 26 units out |

`maxZ` is what guarantees reaction time: an invader that close to its dive is not allowed to fire, so every bolt has more than a second of flight.

**Invaders hold fire while the AI pilot is engaged.** Its model sees only a grid of invaders and knows nothing about bolts.

## Atmosphere

Each sector has its own look. The nebula is the same texture with its hue rotated and tinted, and the fog, background and two coloured lights follow. Looks cycle through `ATMOSPHERE.looks`, fading slowly at each sector start (`fadeRate`).

| Sector | Look |
|---|---|
| 1, 6, 11… | Deep Teal (the original; also the menu) |
| 2, 7… | Midnight |
| 3, 8… | Violet Rift |
| 4, 9… | Seafoam |
| 5, 10… | Verdant |

Two rules for any look, both enforced by tests:

- **Cool and dim only.** Teal, blue, violet, green. A red and a pink backdrop were tried and were hard on the eyes for a whole sector. Keep `nebulaHueDeg` between −60 and 70 and the tint dark.
- **Never amber or orange.** That colour is reserved for enemy fire, so a bolt stands out against every backdrop.

**Drift.** The nebula slides slowly across the backdrop (`nebulaDrift`, in texture widths per second), so space feels travelled through.

## Distant scenery

Far behind the fight, to give a sense of going somewhere. Settings are in `BACKDROP`.

- **Planets.** One at a time, and the ship flies *toward* it, the way the stars stream past. A planet appears small beside the point the ship is heading for, then keeps getting bigger while it slides outward to the edge of view. The growth is steady: the same percentage every second, about twice the size every 80 seconds, so it is visibly larger every few seconds for the whole pass. (A true constant-speed approach barely changes for minutes and then rushes; it read as "not growing".) A pass takes two to three and a half minutes, by which time the planet is a large limb in the corner, then the sky is empty for 8 to 22 seconds. It never crosses the middle of the frame, where invaders arrive. About 40% have rings; a ring thins out over a few seconds once its planet has left the view. Colours are cool and muted, and the brightness is kept under the bloom threshold so a planet never looks like something to shoot.

  | Setting in `BACKDROP.planets` | What it does | Default |
  |---|---|---|
  | `startRadius` | How big it looks at first sight (fraction of the frame's half-height) | 0.11 to 0.15 |
  | `startOffsetX`, `startOffsetY` | Where it first appears, measured from the heading point: sideways and upward | 0.27 to 0.36, 0 to 0.08 |
  | `grownBy`, `passSeconds` | It looks `grownBy` times bigger after `passSeconds`, growing at a steady rate | 4× in 140 to 180 s |
  | `maxNearness` | A planet still in view at this much growth fades out (only reached on narrow screens) | 7× |
  | `fadeInSeconds` | It emerges from the dark instead of popping in | 9 s |
  | `ringTrailSeconds` | How long a ring takes to thin out after its planet has left the view | 8 s |

  To make it grow faster, lower `passSeconds` (or raise `grownBy`); slower, the opposite. How big it is when it leaves is set by geometry, not by those two: it is the ratio of `startRadius` to `startOffsetX`, so for a planet that looms larger, start it bigger or closer to the heading point (but not below about 0.25, or it reaches the lanes; a test guards this). Keep `startOffsetY` small: a planet that starts high climbs out through the top edge while it is still small. On a narrow (portrait) screen the planet is sized by the width instead of the height.
- **Shooting stars.** Every 6 to 16 seconds a short streak falls at a slant across the upper sky. They are skipped for players whose system asks for reduced motion.

Both keep moving while the game is paused, like the stars.

## Lighting and post-processing

`LIGHTING` sets how the ships are lit: `environmentIntensity` (reflections of the environment map, which is where a metal hull gets its visible shape), `keyIntensity` (the direct white light, kept gentle because on metal it only adds a hot stripe) and `ambientIntensity`.

| Effect | Setting | What it does |
|---|---|---|
| Bloom | `BLOOM` | Glow on anything bright: shots, bolts, flames, explosions, bright stars. `luminanceThreshold` is set high enough that a lit hull stays below it |
| Vignette | `VIGNETTE` | Darker corners; `darkness: 0` switches it off |
| Chromatic aberration | `CHROMATIC_ABERRATION` | A faint colour fringe at the screen edges only; `offset: 0` switches it off |

## Feedback

| Value | Setting | Default |
|---|---|---|
| Screen shake per kill / per hit | `SCREEN_SHAKE.traumaPerKill` / `traumaPerHit` | 0.22 / 0.6 |
| STREAK LOST notice | `SCORING.streakLostMs` | 1.2 s |
| SECTOR *n* banner | `SECTORS.introMs` | 1.6 s |

## AI pilot

On the hidden `/ai-pilot` route, pressing **P** hands the ship to a hosted model that picks a direction a few times a second while code handles fine aim and firing. Sectors and scoring apply to it; enemy fire does not. See [AI_PILOT.md](AI_PILOT.md).
