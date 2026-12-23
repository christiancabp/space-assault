# Architecture

How Space Assault is put together, for someone about to change it. For the rules of the game and the numbers behind them see [GAMEPLAY.md](GAMEPLAY.md); for how to test a change see [TESTING.md](TESTING.md); for the AI pilot see [AI_PILOT.md](AI_PILOT.md).

## The shape of it

The game is one React Three Fiber `<Canvas>` that is always mounted, with HTML screens layered on top of it.

```text
App.tsx
├── <Game/>  (the Canvas)                  always rendered
│   ├── Scene            lights, environment map, Atmosphere, SpaceBackdrop, BoltLights,
│   │                    explosions, score floaters
│   ├── CameraRig        menu drift, gameplay pose, screen shake
│   ├── PlayAreaManager  keeps play bounds inside the visible frustum
│   ├── Stars            streaming star field
│   ├── MenuShip         the selected ship idling (menu only)
│   ├── GameLoop / Player / EnemyManager / BulletManager   (playing + paused)
│   └── PostFX           bloom, chromatic aberration, vignette (last child)
└── HTML overlays, chosen by game phase
    StartScreen · ShipSelector · HUD · SectorBanner · DamageFlash · TouchControls ·
    PauseScreen · GameOverScreen · LoadingScreen
```

The phase lives in `gameStore`:

```text
menu ⇄ shipSelect
menu → playing ⇄ paused → gameOver → menu | playing
```

## Where state lives

There are three kinds of state, and picking the right one matters for performance.

| Kind | Used for | Examples |
|---|---|---|
| **Zustand store** | Anything React has to draw, or that several systems read | `gameStore` (phase, score, lives, kills, streak), `enemyStore`, `bulletStore`, `playerStore`, `effectsStore`, `runStore` (sector, banner), `settingsStore`, `playAreaStore`, `aiPilotStore` |
| **Module-level mutable object** | Per-frame values that must never cause a re-render | `gameClock`, `sectorDirector`, `enemyFire`, `collisionState`, `touchInput`, `aiInput`, the fading look in `Atmosphere.tsx` |
| **Component ref** | Something one component owns | mesh refs, the ship's roll state, a bolt's orb |

Two rules follow from this:

- **Per-frame work reads stores with `getState()`**, inside `useFrame`, instead of subscribing. A subscription re-renders the component on every change.
- **A store is written on transitions, not every frame**, wherever possible. `runStore` is written a handful of times per sector. The exceptions are entity positions (`enemyStore`, `bulletStore`), which the collision system needs; that cost is why at most 14 invaders are alive at once.

Only two things are persisted (localStorage, via zustand `persist`): the chosen ship and the audio settings.

## One frame

`GameLoop` registers its `useFrame` at priority `-1`, so it runs before everything else:

1. **Clock.** `stepGameClock(phase, rawDelta)` advances `gameClock` only while `playing`, with the frame delta clamped to `MAX_FRAME_DELTA` (0.1 s).
2. **Collisions.** `checkCollisions()` resolves shots against invaders, invaders against the ship, and enemy bolts against the ship, using where everything was at the end of the previous frame.
3. **Everything else**, at default priority: the player moves and fires, `EnemyManager` steps the sector director and the enemy fire control, each invader and bullet moves itself, effects animate.

### The game clock

`src/game/gameClock.ts` holds `elapsed` (seconds of unpaused play this run), `delta` (this frame's step) and `timeScale`. **Anything that affects gameplay reads the game clock**: movement, fire rate, the double-tap window, the barrel roll, spawns, enemy fire, banners, post-hit invulnerability. Pausing therefore freezes all of it for free.

Purely visual animation stays on R3F's own clock so it keeps moving behind the pause menu: stars, engine flames, camera drift and shake, explosions, score floaters, the atmosphere fade.

### Pause

`Player`, `EnemyManager`, `BulletManager` and `GameLoop` stay **mounted** through `paused` and simply do nothing. That is what keeps the ship's position, a roll in progress, the spawn schedule and every invader and bolt exactly where they were. Do not gate these on `phase === 'playing'` in JSX.

### Resetting a run

`resetRun()` (`src/game/resetRun.ts`) is the only place that knows what a clean slate is. It clears entities and effects and resets the clock, the sector director, the enemy fire control and the collision system's carried state. Screens call `resetRun()` and then `startGame()` or `resetGame()`.

**If you add state that lives for one run, add its reset there.** A test in `resetRun.test.ts` should cover it.

## Systems

Each gameplay system is split the same way: a **pure module** that decides, and a **thin caller** that reads the stores and applies the decision. The pure half has no React, three.js or store imports, so it is unit-tested directly.

| System | Decides (pure, tested) | Applies |
|---|---|---|
| Collisions | `systems/collisionMath.ts` | `systems/collisionSystem.ts` |
| Scoring | `systems/scoring.ts` | `gameStore.registerKill()` |
| Sectors | `game/sectorPlan.ts` (what a sector contains), `game/sectorDirector.ts` (when things happen) | `game/sectorRuntime.ts` |
| Enemy fire | `game/enemyFire.ts` | `game/enemyFireRuntime.ts` |
| Atmosphere | `game/atmosphereLook.ts` | `game/Atmosphere.tsx` |
| Stars | `entities/starStream.ts` | `entities/Stars.tsx` |
| Landing ring | `effects/landingRingPose.ts` | `effects/LandingRing.tsx`, `effects/BoltLights.tsx` |
| Distant scenery | `effects/backdropPlan.ts` | `effects/SpaceBackdrop.tsx` |
| Ship materials | `ships/shipMaterials.ts` | `ships/ShipModel.tsx` |
| Input | `input/doubleTap.ts`, helpers in `hooks/useKeyboard.ts` | `entities/Player.tsx` |

The step functions return a shared frozen "nothing happened" value (`IDLE_STEP`, `IDLE_FIRE`) on quiet frames. The caller compares by identity and returns, so an uneventful frame allocates nothing and writes nothing.

### The lane rule

Invaders keep the x and y they spawned at and only move in z, toward the ship. Enemy bolts follow the same rule. This is a deliberate constraint, not a simplification waiting to be lifted:

- The AI pilot's grid (`src/ai/grid.ts`) treats every invader as a fixed cell.
- Formations are defined purely by where and when invaders spawn.
- "Leave the lane" is always a complete answer to a threat, which keeps the game readable from behind the ship.

Anything that moves sideways breaks all three. If you add it, keep it off the `/ai-pilot` route.

### Collisions

Bullets move up to 4 units a frame and a diving invader up to 2, so a plain overlap test at the end of the frame can miss. `collisionSystem` remembers every entity's previous z and tests the whole step:

- **Shot against invader:** full swept test in z (`sweptBoxesIntersect`).
- **Invader or bolt against the ship:** overlapping now, or stepped clean through this frame (`boxesIntersectOrPassed`). Not the full sweep, because the ship moves sideways and its invulnerability can end between frames; replaying last frame's overlap would hit with something that has already gone by.

A rolling or post-hit-invulnerable ship is skipped entirely: invaders and bolts pass through it.

## Reusable building blocks

### `LandingRing`

`src/effects/LandingRing.tsx` marks where something flying down a lane will cross the ship's plane. From behind the ship, depth is hard to judge; the ring shows which lane to leave. It starts faint and wide and firms up as the object closes in, then hides once the object has passed.

Render it as a **child of the moving object's group**. It reads its parent's z each frame and places itself on the plane.

```tsx
<group ref={movingRef}>            {/* moves along z only */}
  <group ref={pulsingRef}>…</group> {/* anything that scales or spins goes here */}
  <LandingRing launchZ={launchZ} color="#ffb020" radius={0.75} width={0.12} />
</group>
```

Two requirements: the parent must move along z without being scaled or rotated, and `launchZ` must be the z it started from (captured once, for example with `useState`). Enemy bolts use it today (`Bullet.tsx`); a diving invader is the obvious next user. The ramp itself is `landingRingPose()` in `landingRingPose.ts`.

The ring is one flat square with a small shader: a thin line brighter than 1 (so the bloom pass lifts it) plus a soft glow either side. Pass `glow` and `boost` along with `radius` and `width`.

### A fixed pool of lights (`BoltLights`)

The light a ring casts on the ship comes from `src/effects/BoltLights.tsx`, not from the ring itself, because of a three.js rule worth knowing: **the number of lights is compiled into every lit material's shader.** Mount or unmount a light mid-game and every one of those shaders recompiles, which is a visible hitch.

So lights that come and go are a fixed pool, mounted once for the life of the scene and left at zero intensity until needed. Each frame the bolts nearest to arriving are handed one each. Use the same approach for any future light that follows a moving thing (an explosion flash, a muzzle flash).

### A rig that follows the camera (`SpaceBackdrop`)

Far scenery hangs off one group that copies the camera's position and rotation each frame. Its children are then placed in plain "frame" terms (this far across the view, at this depth) and work on any screen shape. It is also how truly distant things should behave: they do not shift when the camera drifts or shakes.

What appears and where is decided in `backdropPlan.ts`, which returns positions as fractions of the visible frame.

The planet is flown toward, not scrolled past. Everything about its motion comes from one number, its nearness (distance at first sight divided by distance now): seen size and offset from the heading point both scale with it. Nearness grows at a steady rate (`grownBy ^ (t / seconds)`, the same percentage every second) rather than the `1 / (1 - t / T)` of a constant-speed approach, which is flat for minutes and then rushes, and read as a planet that was not getting bigger. The heading point is the direction of travel (world −z) projected into the frame; in play the camera looks down at the ship, so it sits above the middle of the screen. Three details make the planet safe to draw at any size:

- **It is squashed almost flat along the view direction** and placed far behind everything, so it cannot poke forward into the play field. Its shader lights it with the sphere's own normals, so it still looks round.
- **Stars are masked out of its disc.** Stars are meant to be infinitely far, but as geometry they sit all through the play field, nearer than the planet. `planetMask.ts` holds one shader uniform shared by reference between `SpaceBackdrop` (writes the disc's centre and radius in pixels) and the star material (skips pixels inside it).
- **It fades in** over its first seconds; the material is transparent only for that. The planet is removed when its disc has left the frame; a ring reaches about twice as far, so it thins out over a few seconds after that (`ringTrail`) instead of blinking out. The current state of the sky is the exported `sky` object there, so it can be poked from the console (see [TESTING.md](TESTING.md)).

### Other pieces worth knowing

- **`gameClock.timeScale`** multiplies game time. It is 1 in the game; in the browser console it is the easiest way to fast-forward to a later sector or freeze a moment.
- **`playSfx(name, rate)`** takes an optional playback-rate factor on top of the random pitch variance. Kill explosions rise with the streak; enemy fire reuses the laser sample pitched down.
- **`spawnFloater(position, text, variant)`** puts text at a world position; `variant` selects a CSS class (`floaterClass.ts`).
- **`addTrauma(amount)`** drives screen shake; `CameraRig` renders trauma squared and decays it.

## Rendering

- **Models** are GLBs rendered with drei `<Clone>` from config (`shipConfigs.ts`, `enemyConfigs.ts`). Only the selected ship is preloaded; the rest stream on demand.
- **Shaders** in `src/effects/shaders/` draw stars, explosions and engine flames. The nebula has its own small shader in `Atmosphere.tsx` that rotates the texture's hue.
- **Post-processing** is one pass (`PostFX.tsx`): bloom, a colour fringe at the screen edges, and a vignette. Anything meant to glow uses an emissive or unlit material with `toneMapped={false}`.
- **A custom shader must never output NaN.** Bloom blurs the frame repeatedly, and any average that includes a NaN is a NaN, so one bad pixel turns the whole screen black. The usual culprit is `pow(x, y)` with a slightly negative `x`: a texture coordinate can dip below 0 at a triangle's edge under anti-aliasing. Clamp first (`pow(max(x, 0.0), y)`). This happened with the shooting star.
- **Ship materials** can be adjusted per ship (`glow`, `metalness` in `shipConfigs.ts`, applied by `applyShipLook`), because the models come from different authors.
- **Atmosphere** (`Atmosphere.tsx`) owns the nebula, fog, background colour and the two coloured lights, and fades them to a new look each sector. The key light, ambient light and environment map stay in `Scene.tsx`.

File names that differ only by case clash on macOS. That is why the pure halves are `atmosphereLook.ts` and `landingRingPose.ts`, next to `Atmosphere.tsx` and `LandingRing.tsx`.

## The serverless function

`api/pilot.ts` is the only server code: a proxy that forwards a small grid snapshot to the TypeSafe API with a server-side key. It has no login, so it carries three guards, each an exported pure function:

1. **Same origin only** (`isSameOrigin`): the request's `Origin` must match its `Host` and scheme, so another website cannot make its visitors spend the key.
2. **Rate limit** (`createRateLimiter`): 150 requests a minute per client (IPv6 counted by /64) and 600 paid calls a minute in total, per warm instance.
3. **Strict input** (`sanitizeState`): the state is validated and rebuilt field by field, so nothing but a bounded grid of digits reaches the model.

These are a brake, not a budget: counters live in one instance's memory and reset on a cold start. A durable cap needs a Vercel Firewall rate-limit rule and a spend limit on the TypeSafe key. The accepted trade-offs are listed in the file's header comment.

Two constraints are easy to break:

- **No runtime imports.** The function is deployed as native ESM, and a relative import crashed production once. Type-only imports are fine. A test enforces this.
- **Its tests live in `src/ai/pilotApi.test.ts`,** because every file under `/api` is deployed as a function.

The Vite dev middleware in `vite.config.ts` applies the same guards, so `npm run dev` serves `/api/pilot` safely without `vercel dev`.

## Adding things

**A new enemy behaviour.** Add fields to `Enemy` in `types/game.types.ts`, set them where invaders are created (`createEnemy` in `enemyStore.ts`, fed by the sector plan), and act on them in `Enemy.tsx`. Keep the lane rule. Put any decision logic in a pure module with a step function.

**A new per-run system.** Follow enemy fire: a pure module with module-level state and a `step` function, a thin runtime that applies it, one call from `EnemyManager`'s `useFrame`, and a reset in `resetRun()`.

**A new tunable.** Put it in `GAME_CONFIG` with a comment saying what changing it does, and add a line to [GAMEPLAY.md](GAMEPLAY.md).

**A new asset.** Files under `/models`, `/sounds`, `/textures` and `/hdri` are cached for a year and are not content-hashed, so a replacement needs a new file name. Update the attribution file next to it and the in-game credits screen.
