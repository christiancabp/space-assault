# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Space Assault is a 3D space shooter game built with React Three Fiber. It's a Galaga-style game with:

- Third-person behind-the-ship perspective
- Streaming star field for motion illusion
- Enemies that approach slowly then dive fast
- Numbered sectors (waves): each a little denser and faster than the last, with small formations from sector 3, a SECTOR CLEAR moment, a breather and a no-escapes bonus
- Simple collision detection

## Development Commands

```bash
npm run dev      # Start dev server with HMR + local /api/pilot middleware (localhost:5173)
npm run build    # Type-check with tsc then bundle with Vite
npm run lint     # Run ESLint on all files
npm test         # Run the unit tests once (Vitest, node environment, src/**/*.test.ts)
npm run preview  # Preview production build locally
```

## Tech Stack

- React 19 + TypeScript 6 + Vite 8 (Rolldown)
- @react-three/fiber - React renderer for Three.js
- @react-three/drei - R3F utilities
- Zustand - State management
- Vitest - unit tests for the pure logic (own minimal `vitest.config.ts`, so tests never load `vite.config.ts` and its dev middleware)

### Dependency ceilings (checked 2026-12-22 — re-check before bumping past them)

- **three is capped below 0.188** by `postprocessing` 6.x's peer range (`< 0.188.0`). Move three and `@types/three` together, and only once a `postprocessing` release accepts the new minor. r188 also makes `AmbientLight` add specular to PBR materials — expect to retune the ambient intensities in `Scene.tsx` / `ShipPreviewCanvas.tsx`.
- **TypeScript is capped at 6.0.x** by `typescript-eslint` 8 (peer `<6.1.0`). TypeScript 7 is the native compiler and has no JS compiler API for the linter yet.
- **React must stay below 19.4** while on `@react-three/fiber` 9.8 (peer `<19.4`).
- **`@types/node` stays on the 24 line** — don't type against Node APIs newer than what runs the function (`engines.node`).
- **No `@vercel/node` package:** `api/pilot.ts` declares the two request/response shapes it needs locally and carries a `/// <reference types="node" />` because Vercel compiles it against the root `tsconfig.json` (no `types`), and TypeScript 6 loads no `@types` packages by default.
- **Chunk splitting** lives in `vite.config.ts` as `build.rolldownOptions.output.codeSplitting.groups` (path regexes; Rolldown rejects the old object-form `manualChunks`). The same block marks `n8ao` side-effect-free so the unused ambient-occlusion code (~20 KB gzip) is tree-shaken out.

## Architecture

### File Structure

``` bash
src/
├── App.tsx                 # Game + UI overlay orchestration
├── ai/                     # AI pilot (TypeSafe/Jev): aiInput, pilotState, pilotMapping,
│                           # pilotClient, AiPilotController (self-clocked decision loop)
├── audio/                  # soundManager.ts - Web Audio SFX/music (gain buses, phase-driven);
│                           # playbackRate.ts - pure SFX pitch arithmetic (variance x streak rate)
├── config/
│   ├── gameConfig.ts       # Tunable values (speeds, bounds, SECTORS, ENEMY_FIRE, SCORING, ATMOSPHERE, BACKDROP,
│   │                       # LIGHTING, EXPLOSIONS, SCREEN_SHAKE, AUDIO, BLOOM, VIGNETTE, CHROMATIC_ABERRATION, UI)
│   ├── shipConfigs.ts      # Ship transforms, hitboxes, engine mounts, optional glow / metalness
│   └── enemyConfigs.ts     # Invader transforms, hitboxes, explosion tints
├── effects/                # ExplosionManager, ScoreFloaterManager, EnginePropulsion + GLSL shaders;
│                           # LandingRing (reusable "it will cross here" ring; pose math in landingRingPose.ts);
│                           # BoltLights (fixed light pool: the ring's light on the ship);
│                           # SpaceBackdrop (planet fly-by + shooting stars; plan in backdropPlan.ts,
│                           # planetMask.ts keeps stars off the planet's face);
│                           # floaterClass.ts - pure floater variant -> CSS class
├── entities/               # Player, Enemy, Bullet, Stars, MenuShip components;
│                           # starStream.ts - pure star wrap (keeps spacing over a long frame)
├── game/                   # Canvas (Game), Scene, GameLoop (steps the game clock, runs systems),
│                           # CameraRig (menu drift + shake), PlayAreaManager (frustum-derived bounds),
│                           # PostFX (bloom + edge colour fringe + vignette), gameClock (pausable gameplay time),
│                           # Atmosphere (per-sector nebula/fog/lights; pure half in atmosphereLook.ts),
│                           # enemyFire (pure: who shoots, when) + enemyFireRuntime (applies it),
│                           # sectorPlan (pure: difficulty ramp, invader mix, formations, spawn plan),
│                           # sectorDirector (the spawner: sector flow, cap, breather, invader ids),
│                           # sectorRuntime (applies the director's answer to the stores),
│                           # resetRun (the one per-run reset)
├── hooks/                  # useKeyboard (phase-aware: swallows Space/arrows only during play)
├── input/                  # touchInput.ts - shared mutable touch state + fullscreen helper;
│                           # doubleTap.ts - pure double-tap window for the barrel roll
├── invaders/               # InvaderModel (config-driven, drei <Clone>)
├── ships/                  # ShipModel (config-driven, drei <Clone>, boot-preloads selected ship);
│                           # shipMaterials.ts - per-ship glow / metalness fixes
├── shipSelector/           # Ship carousel + preview canvas
├── stores/                 # Zustand: game (phase, score, lives, kills/escapes, streak/bestStreak/
│                           # multiplier/streakBreaks), player, enemy, bullet, effects (explosions/
│                           # floaters/trauma), settings (persisted audio prefs), playArea (live
│                           # bounds), run (current sector + banner, for the UI only),
│                           # aiPilot (autopilot enabled/status/last decision)
├── systems/                # collisionSystem (also triggers explosion/shake/SFX feedback),
│                           # collisionMath (pure AABB + swept-z tests),
│                           # scoring (pure streak multiplier + intercept bonus rules)
├── types/                  # game.types.ts, ship.types.ts
└── ui/                     # HUD, menus, LoadingScreen, DamageFlash, SectorBanner, TouchControls,
                            # AudioSettings, CreditsScreen, CanvasErrorBoundary

public/
├── models/                 # Ship GLBs, compressed (+ models/invaders/; see ATTRIBUTION.md)
├── sounds/                 # CC0 SFX + music (see ATTRIBUTION.md)
├── textures/               # CC0 nebula backdrop (see ATTRIBUTION.md)
├── hdri/                   # night.hdr - self-hosted drei "night" preset (CC0)
├── icon.svg + *.png        # Favicon / PWA / apple-touch icons
└── manifest.webmanifest    # PWA manifest (standalone, portrait)

api/
└── pilot.ts                # Vercel serverless fn — TypeSafe proxy (keeps TYPESAFE_API_KEY server-side);
                            # self-contained, exports decidePilot + its abuse guards (same-origin,
                            # rate limit, strict state) for the Vite dev middleware and the tests

docs/
├── ARCHITECTURE.md         # How the code is organised: state, one frame, systems, reusable pieces
├── GAMEPLAY.md             # The rules and every tunable behind them
├── TESTING.md              # Unit-test conventions + driving the game in the browser
└── AI_PILOT.md             # The AI pilot deep-dive
```

**Keep `docs/` true.** A change to a rule or a number updates GAMEPLAY.md; a new system, store or reusable piece updates ARCHITECTURE.md; a new way to test updates TESTING.md.

### 3D Models

GLB model files are in `public/models/` and loaded at runtime. Both ships and invaders are rendered config-driven via drei `<Clone object={scene}>`: `src/ships/ShipModel.tsx` reads `shipConfigs.ts` (`modelPath`, transform, hitbox, engine mounts), `src/invaders/InvaderModel.tsx` reads `enemyConfigs.ts`. There are NO per-ship gltfjsx components anymore — `<Clone>` renders the file's own node hierarchy, which survives GLB recompression (gltfjsx-baked JSX does not: quantization rewrites node transforms and the baked transforms go stale).

The 9 ship GLBs (rocketship, guardians-ship, planet-express, rick-n-morty, sayan-capsule, space-shuttle, starship, tie-fighter, time-machine) are compressed with `@gltf-transform/cli optimize --compress meshopt --texture-compress webp --texture-size 1024 --simplify false` (65 MB → 5.6 MB). drei's `useGLTF` wires the meshopt decoder by default — no app code needed. Two caveats learned the hard way:

- Config transforms in `shipConfigs.ts` are tuned against the *rendered* pose. tie-fighter and rocketship originals had root matrices that the old hand-tuned components ignored; their roots were normalized (scale-only / identity) before compression so `<Clone>` matches the tuned configs. If you re-derive from the original Sketchfab downloads, re-apply that normalization (see git history of `public/models/`).
- Only the persisted selected ship is preloaded at boot (`ShipModel.tsx` module scope); the rest stream on demand behind the ship-selector's Suspense. Keep it that way — preloading all ships was the 65 MB first-load bug.

Enemy models live in `public/models/invaders/` (invader_1/3/5, boss_invader — classic Space Invaders sprites, 64 KB total, left uncompressed); per-type transforms/hitboxes/explosion tints are in `src/config/enemyConfigs.ts`.

All models are CC-BY-4.0 (see `public/models/ATTRIBUTION.md` and the in-game CREDITS screen — update both when models change). `scripts/measure-glb.mjs [dir]` prints bounding boxes/centers for tuning configs (raw accessor min/max — NOT meaningful on quantized GLBs; use `npx @gltf-transform/cli inspect` for those). `scripts/check-glb-names.mjs [dir|file]` dumps node/material name sets.

### Key Patterns

1. **useFrame for game loop** - All entity updates use `useFrame` and move by the game clock's delta (pattern 9), not the raw frame delta, for frame-rate independent movement
2. **Zustand outside React** - Collision system uses `getState()` to access stores without subscriptions
3. **useRef for meshes** - Direct mesh manipulation in useFrame avoids re-renders
4. **Entity-Manager pattern** - Manager subscribes to array, Entity handles its own behavior (also used for explosions and score floaters)
5. **Layered rendering** - R3F Canvas always renders; HTML UI overlays conditionally based on game phase
6. **Direct store calls, no event bus** - collisionSystem triggers feedback (spawnExplosion, addTrauma, playSfx) the same way it removes entities
7. **Module-level mutable input** - keyboard Set and touchInput object are read in useFrame without re-renders; Player merges both (stick deflection >0.6 = digital press, so double-tap logic covers double-flick). The AI pilot adds a third source, `aiInput` (src/ai/aiInput.ts); when engaged Player reads it instead of keyboard/touch
8. **Trauma screen shake** - hits add trauma (0..1), CameraRig renders trauma² as detuned-sine offsets and decays it
9. **Game clock for gameplay time** - `src/game/gameClock.ts` is module-level mutable state (`elapsed`, `delta`, `timeScale`; same idea as `touchInput`). `GameLoop` advances it once per frame, only while `phase === 'playing'`, with the raw delta clamped to `GAME_CONFIG.MAX_FRAME_DELTA` (0.1 s). Anything that affects gameplay reads it - movement, fire rate, double-tap window, barrel roll, the sector schedule, breather and banner timing (`sectorDirector.ts`), post-hit invulnerability (`PLAYER_INVULN_MS`) - never `state.clock`, `Date.now()`, `setTimeout` or the raw `useFrame` delta. Purely visual animation (stars, flames, camera, explosions, floaters) stays on the R3F clock and keeps moving behind the pause screen. Times on the game clock start at 0 each run, so "never happened" is `-Infinity`, not `0`. Ordering is explicit: `GameLoop` registers `useFrame` at priority **-1** so it runs before every default-priority entity; keep it negative - a positive priority switches off R3F's automatic rendering.
10. **Entities live for the run, not the phase** - `GameLoop`, `Player`, `EnemyManager` and `BulletManager` stay mounted through `paused` and idle themselves unless `phase === 'playing'`, reading the phase with `useGameStore.getState()` inside `useFrame` (a render closure can be a frame stale). Per-run state that must outlive a component instance goes in a store or a module, not a ref.
11. **One reset: `resetRun()`** - `src/game/resetRun.ts` clears enemies, bullets, effects, the player, the game clock, the sector director (back to before sector 1, ids from `enemy-0`), the run store (sector 1, no banner) and the collision system's carried state. Start, play-again and quit-to-menu all call it, then `startGame()` / `resetGame()` (which zero score, lives, `kills`, `escapes`, `streak`, `bestStreak`, `streakBreaks` and put `multiplier` back to 1). New per-run state gets its reset added there, never in a screen component.
12. **Swept collisions** - `collisionSystem` remembers each bullet's and invader's last z and tests the whole frame's path (`src/systems/collisionMath.ts`, pure and unit-tested), so a 55-61 units/s closing speed (bullet 40 + dive 15, up to 21 in late sectors) can't step over a 1.2-deep invader on a slow frame. Bullet–invader gets the full sweep (`sweptBoxesIntersect`: neither moves sideways). Invader–ship gets the end-of-frame test plus a pass-through check only (`boxesIntersectOrPassed`): the ship slides sideways and its roll/invulnerability can end between frames, so last frame's z overlap must not be paired with this frame's x/y.

13. **Scoring: one kill action, pure rules** - `src/systems/scoring.ts` (pure, unit-tested; numbers in `GAME_CONFIG.SCORING`) holds the rules: `multiplierForStreak` = 1 + floor(streak / `killsPerTier`) capped at `maxMultiplier`, with the streak already counting the kill being scored; `scoreKill` adds the `interceptMultiplier` for an invader whose `phase` is `'attacking'`; `killPitchRate` is the explosion's playback-rate factor. The single bullet-kill site in `collisionSystem` calls `useGameStore.registerKill(intercept)`, which updates `score`, `kills`, `streak`, `bestStreak` and `multiplier` in one `set()` and returns `{ points, streak, multiplier, tierUp }` for the feedback (floater text + optional `variant` CSS class, `playSfx('explosion', rate)`). `enemyEscaped` and `loseLife` reset `streak`/`multiplier`, never `bestStreak`. There is deliberately no combo timer. `multiplier` is the one the latest kill earned (1 with no streak), which is what the HUD badge shows (`StreakBadge` in `HUD.tsx`, from `badgeMinMultiplier`). `hasStreakBadge(multiplier)` in `scoring.ts` is the one test for "a streak worth showing"; when `enemyEscaped` / `loseLife` break such a streak the store increments `streakBreaks`, and the HUD shows STREAK LOST while that count is ahead of the one it has dismissed - counted in the store because a streak can reach x2 and break inside one frame, between two renders. `kills` is a counter - never derive it from `score`; `addScore` is for bonus awards that are not kills (the sector clean bonus).
14. **Sectors: plan up front, release on the game clock** - the only spawner is the sector director. `src/game/sectorPlan.ts` (pure, unit-tested; numbers in `GAME_CONFIG.SECTORS`) holds the rules: `getSectorParams(n)` (invader count, spawn interval, approach / dive speed, formation chance - sector 1 is the base `ENEMY_*` values), `pickInvaderType(n, rng)` (weights in `SECTORS.mix`; regular invaders only, never the boss), `FORMATIONS` (row, column, wedge, flanks as slot lists of `xFrac` / `yFrac` / `delayMs`) and `planSector()`, which builds the sector's whole spawn list with an injected `rng`. Positions are fractions of the live spawn corridor, converted by `createEnemy(id, spawn)` at spawn time. `fitFormation` enforces the gap guarantee: a group of 2+ must leave a free stretch of the corridor at least ship hitbox width + 2 x `gapMargin` wide, and is thinned (down to a single invader) until it does - a lone invader is always allowed. `src/game/sectorDirector.ts` holds the per-run state at module level (sector, plan, next index, schedule offset, breather end, escapes at sector start, id counter) and one decision function, `stepSectorDirector(nowMs, alive, escapes, corridor, rng)`, which returns what to do this frame (`spawns`, `sectorStarted`, `sectorCleared` with its bonus, `bannerExpired`) or the shared `IDLE_STEP`; it touches no store. `src/game/sectorRuntime.ts` (`tickSectors()`, called from `EnemyManager`'s `useFrame` while playing) feeds it the stores and applies the answer. Rules it implements: a group goes in only when all of it fits under `maxConcurrent` (otherwise it waits and the rest of the schedule shifts by the wait); a sector is cleared when everything is released and nothing is alive; no escape during the sector pays `cleanBonusPerSector` x n through `addScore` (flat, hits don't matter); then `breatherMs` with no spawns and the next sector opens with an immediate spawn. If the corridor narrows mid-sector the unreleased entries are re-planned. Each invader carries its own `approachSpeed` / `attackSpeed` (set at spawn; `Enemy.tsx` reads them, not the config). **Invaders still never move in x or y and never shoot** - formations are only where and when they spawn; the AI pilot depends on that. The UI reads `src/stores/runStore.ts` (`sector`, `banner`), written on transitions only, never per frame.
15. **Pure helpers beside browser-only code** - arithmetic that lives inside a component or the audio layer is pulled into a small pure module so it can be unit-tested in node: `src/audio/playbackRate.ts` (`sfxPlaybackRate(random, rate)`: the +/- `AUDIO.pitchVariance` band times the caller's rate, used by `playSfx`), `src/effects/floaterClass.ts` (`floaterClassName(variant)`: floater variant -> CSS class for `ScoreFloaterManager`), `src/entities/starStream.ts` (`wrapStarZ(z, resetZ, despawnZ)`: a star that passes the camera wraps by the field's depth and keeps its overshoot - snapping every passed star to `resetZ` put them all on one plane after a long frame, the "wall of stars" bug), plus `src/input/doubleTap.ts` and `src/systems/collisionMath.ts`. Do the same for new logic rather than testing through a component.
16. **Enemy fire: one telegraphed bolt at a time** - `src/game/enemyFire.ts` (pure, unit-tested; numbers in `GAME_CONFIG.ENEMY_FIRE`) picks a shooter on a cadence, and `enemyFireRuntime.ts` applies it from `EnemyManager`'s `useFrame` right after `tickSectors()`: `enemy.charging` lights a wind-up glow (`Enemy.tsx`), then `createEnemyBolt()` adds a bullet whose `ownerId` is the shooter's id (anything not `'player'` is a bolt). A bolt obeys the lane rule (shooter's x/y, z only), is drawn as an amber orb + tail with a `LandingRing` (`Bullet.tsx`), and `collisionSystem` tests it against the ship like a diving invader (a roll or post-hit invulnerability lets it through). Shooting the glowing invader cancels the shot. **Invaders hold fire while the AI pilot is engaged** (its grid and prompt know nothing about bolts). A missed bolt is removed at `ENEMY_FIRE.despawnZ`, just behind the ship, so it never flies up to the camera. Reset in `resetRun()`.
17. **Atmosphere: one look per sector, cool only, amber reserved** - `src/game/Atmosphere.tsx` owns the nebula (a small shader that hue-rotates, tints and slowly slides the one texture), fog, background and the two coloured lights, and eases them toward `lookForSector(runStore.sector)` each frame (`atmosphereLook.ts`, pure). The fade state is module-level mutable (pattern 9's idea), not a memo: the React Compiler lint rejects mutating a `useMemo` value in `useFrame`. Looks are `GAME_CONFIG.ATMOSPHERE.looks`; the first is the original look and the menu's. Two rules, both tested: **cool and dim only** (the owner found a red and a pink backdrop hard on the eyes - keep `nebulaHueDeg` within -60..70) and **never amber/orange** (that colour belongs to enemy fire).
18. **`LandingRing` for "it will cross here"** - `src/effects/LandingRing.tsx`: render it as a child of a group that moves along z (unscaled, unrotated - put anything that pulses in a sibling group) with the z it launched from; it parks itself on the ship's plane and firms up as the object closes in. Used by bolts; reuse it for anything that keeps its lane.
19. **Lights that come and go are a fixed pool** - three.js compiles the light COUNT into every lit material, so mounting/unmounting a light mid-game recompiles them all (a hitch). `src/effects/BoltLights.tsx` mounts `ENEMY_FIRE.markerLights` point lights once, at zero, and each frame hands them to the bolts nearest to arriving (the ring's light on the ship). Do the same for any future moving light.
20. **Far scenery hangs off a camera-following rig** - `src/effects/SpaceBackdrop.tsx` copies the camera's position + rotation onto one group and places things in frame fractions decided by `backdropPlan.ts` (pure; its exported `sky` object is the live state, pokeable from the console). **A planet is flown TOWARD, not scrolled past** (the owner's correction: sliding it down the screen at a constant size read as it receding): it appears small beside the heading point (world -z projected into the frame, above screen centre in play), and its size and offset both scale with one nearness number, so it grows and slides outward. **Nearness grows at a steady rate** (`grownBy ^ (t / seconds)`, about double every 80 s), not the `1 / (1 - t / T)` of a constant-speed approach: that is flat for minutes then rushes, and the owner saw it as a planet that did not grow. How big it gets before leaving is the ratio of `startRadius` to `startOffsetX`, not the growth numbers. A ring outreaches the disc, so it thins out over `ringTrailSeconds` after the disc leaves instead of blinking out. It is squashed flat along the view at `BACKDROP.planets.depth` (behind everything; lit with the sphere's own normals), stars are masked out of its disc through the shared uniform in `planetMask.ts`, and it fades in. Cool/muted, under the bloom threshold, never across the middle. Shooting stars are skipped under `prefers-reduced-motion`.
21. **A shader must never output NaN** - bloom blurs the frame, and one NaN pixel spreads to a fully black screen (no error, healthy fps). `pow(x, y)` with a slightly negative `x` does it: a uv can dip below 0 at a triangle edge under MSAA. Always `pow(max(x, 0.0), y)`. Found with the shooting star.
22. **Per-ship material fixes** - `ShipConfig.glow` (emissive strength) and `metalness` are applied to the loaded model's shared materials by `applyShipLook` (`src/ships/shipMaterials.ts`) in `ShipModel`. Starship ships with a full-strength glow map and metalness 1 (a white glare from behind), so it uses 0.12 / 0.4. Scene-wide ship lighting is `GAME_CONFIG.LIGHTING`: metal shows its shape through environment reflections, so the key light stays gentle.
23. **macOS file names are case-insensitive** - `Atmosphere.tsx` + `atmosphere.ts` (or `LandingRing.tsx` + `landingRing.ts`) is one file to the OS and breaks `tsc`. Name the pure half differently (`atmosphereLook.ts`, `landingRingPose.ts`). After such a rename the running dev server keeps the old mapping until the importing file is touched.

### Lint Gotchas (React Compiler rules)

- `react-hooks/purity`: `Math.random()` in `useMemo` is flagged - wrap one-time random buffer generation in targeted `eslint-disable` blocks (see Stars.tsx, Explosion.tsx)
- `react-hooks/set-state-in-effect`: no synchronous setState in effect bodies - use adjust-state-during-render (DamageFlash.tsx, SectorBanner.tsx) or setState inside timeout callbacks (LoadingScreen.tsx)

### Verification Workflow

Pure logic is unit-tested with Vitest (`npm test`): tests sit next to the code as `*.test.ts`, import `describe`/`it`/`expect` from `'vitest'` (no globals), run in node, and are type-checked by `npm run build`. Tests that pull in `collisionSystem` mock `../audio/soundManager` and `../ai/trace` (browser-only side effects). Anything that needs a canvas is still checked in the browser.

Before driving the game in any automated browser, mute it (`useSettingsStore.setState({ musicMuted: true, sfxMuted: true })`). Vite 8 allows one dev process per project: if the owner's `npm run dev` is already up on 5173, use it (a second `vite` exits with a command-lock error) and remember edits hot-reload into their tab. Import game modules through the URL the page loaded (`performance.getEntriesByType('resource')`), not the bare path - after HMR the bare path is a second, disconnected copy. `gameClock.timeScale` fast-forwards or freezes play. Full recipe: `docs/TESTING.md`.

In-browser checks use Chrome DevTools MCP (or Playwright MCP when other sessions share Chrome): dispatch synthetic `KeyboardEvent`s/`PointerEvent`s to drive gameplay (keyboard listeners mount with Player, so dispatch AFTER the phase change renders). Mobile: `emulate` viewport `390x844x3,mobile,touch`. The automation browser caps rAF at 30fps - don't trust FPS measurements from it. `requestFullscreen` needs a trusted CDP click, not a synthetic JS click.

### Coordinate System

- X-axis: Left/Right (player movement)
- Y-axis: Up/Down (player movement)
- Z-axis: Back (+) to Front (-) - enemies come from negative Z toward player at Z=0
- Camera: Behind and above player at [0, 8, 10] during gameplay (see `GAME_CONFIG.CAMERA`; menu pose in `GAME_CONFIG.UI.MENU_CAMERA`)

### Game Flow

`menu` ↔ `shipSelect`; `menu` → `playing` ↔ `paused` → `gameOver` → back to `menu` or `playing`

The ship, invaders and bullets are mounted for `playing` and `paused` (frozen in place while paused, behind the pause overlay) and unmounted otherwise.

Inside `playing` a run is a series of sectors (pattern 14): SECTOR n banner (`introMs`) and an immediate first spawn → the sector's invaders → SECTOR n CLEAR (+ PERFECT bonus if nothing escaped) → `breatherMs` breather → sector n+1. All of it is on the game clock, so a pause freezes a breather or a half-released formation exactly where it was. Losing the last life ends the run as before; the game-over screen shows the sector reached (`runStore.sector`). `SectorBanner` (`src/ui/SectorBanner.tsx`, `role="status"`, no pointer events) stays mounted through `paused` like the HUD, hidden by its `paused` class with the entrance animation held, so resuming does not replay it; the HUD shows the current sector on the ENEMY row (on `/ai-pilot` below 760px wide it moves under LIVES, because the centred AI toggle reaches that row, and reads "SEC n" under 380px).

A LoadingScreen overlay (drei `useProgress`) covers everything until assets settle. The camera belongs to CameraRig in all phases: cinematic drift on the menu, eased transition into the gameplay pose on start, trauma shake during play.

## AI Pilot (TypeSafe / Jev)

A toggleable autopilot that plays the game in real time using TypeSafe's Jev model. Off by default; press **P** (or the HUD button) during play to engage; any movement key or a second press hands control back.

> **Full deep-dive (request/response, decision mapping, grid target-lock, findings): [`docs/AI_PILOT.md`](docs/AI_PILOT.md).** The summary below is the quick reference.

**Hidden feature:** the pilot's UI (button, mini-map, readout) and the P hotkey only appear when the app is opened at the **`/ai-pilot`** route — gated by `AI_PILOT_UNLOCKED` in `src/ai/featureFlag.ts` (pathname ends with `/ai-pilot`). `vercel.json` has an SPA rewrite (`/((?!api/).*) → /index.html`) so that path serves the app in prod. Everywhere else the game shows no trace of it and the controller isn't even mounted (so P is inert and no requests are possible).

- **Flow:** `AiPilotController` (headless, mounted in `App` *outside* the Canvas, only on `/ai-pilot`) runs a self-clocked, single-flight loop while engaged and `phase==='playing'`: `buildPilotState()` → POST `/api/pilot` → `decisionToInput()` writes the module-level `aiInput` (mirrors `touchInput`); `Player` executes `aiInput` every frame. Cadence is **event-driven**: a new request fires only when the front target changes or an invader starts diving (plus an adaptive safety refresh), one in flight, capped at ~2/sec — so most ticks make no request (~0.8/sec typical).
- **State (the "matrix"):** `src/ai/grid.ts` bins the playfield into a 2D grid (`AI_PILOT.gridCols×gridRows`, default 11×5). Enemies keep their spawn x/y and only advance in z (see `Enemy.tsx`), so each is a *fixed cell*; its z becomes an *imminence* 1–9 (9 = about to reach/pass the ship). The snapshot sent to Jev is just `{ grid, dims, ship }`. The same grid renders live as the "AI VIEW" mini-map (`src/ui/MiniMap.tsx`, top-right, desktop only).
- **Decision:** one parallel request asks Jev three Choice questions — `mode` (attack/evade), `aim_horizontal`, `aim_vertical` — reading the grid + ship cell. Code composes them: attack = move toward the most-urgent cell; evade (last resort) = barrel-roll dodge whose i-frames phase through the collision. Question wording lives in `api/pilot.ts` and is the **main behavior lever**.
- **Aim (vernier + target lock):** the model's L/C/R directions are coarse (a cell is wider than the hitbox), so `Player` runs a **fine-align vernier** every frame: within `AI_PILOT.vernierRange` of its target it steers to that invader's *exact* x/y with proportional (decelerating) control (`vernierGain`) and **holds** (moves nothing) once inside `holdDeadzone`. Crucially it **locks onto one invader by id until that invader is destroyed** rather than re-picking the closest each frame — otherwise two similar-distance invaders make the ship flip-flop through the middle (get-close → drift-back → retry). With no invaders it holds position instead of coasting on a stale decision. The model picks the approach; code locks, lands the shot, and holds. This took the kill rate from ~50% to ~90%+.
- **Firing (ABS):** always-be-shooting — the ship holds the trigger the whole time it's engaged (decided in code, not the model). Threat model: invaders hold their fire while the pilot is engaged (pattern 16), so the only danger is a diving invader colliding.
- **Server function:** `api/pilot.ts` is **self-contained** (questions + native `fetch` to `https://api.typesafe.ai/v1/systemone` + handler; no SDK, no relative imports) and also exports `decidePilot`, which the Vite dev middleware (`vite.config.ts`) reuses so **`npm run dev` serves `/api/pilot` with no `vercel dev`**. `TYPESAFE_API_KEY` is read server-side only: `.env.local` (gitignored) locally, Vercel project env in prod.
  - **Gotcha (cost a long debug):** repo is `"type": "module"`, so Vercel runs the function as **native ESM** — extensionless relative imports fail with `ERR_MODULE_NOT_FOUND` and `_`-prefixed helpers aren't shipped. Keep the function self-contained (no relative imports). `package.json` pins `engines.node` to `22.x`.
- **KPIs / stats:** every invader that leaks past the ship awards the enemy +10 (`gameStore.enemyScore`, hooked at `Enemy.tsx`'s despawn), shown in the HUD as "ENEMY". Kills and escapes are real counters (`gameStore.kills` / `gameStore.escapes`, reset with the score), not derived from the two scores (a kill pays 100-1600 depending on streak and intercept, so score says nothing about kill count). Per-game pilot stats live in `aiPilotStore` (`requests`/`decisions`/`engagedMs`, plus `engageStartedAt` for live engaged-time; reset each game by the controller). They surface **live** — an "AI PILOT · LIVE" panel under the score (`src/ui/AiStats.tsx`; desktop always, mobile behind a 📊 icon via `isTouchDevice`) and again on the **Game Over "AI PILOT — SESSION STATS"** panel: kills vs escapes, kill rate, decisions/sec, requests/sec, total decisions, time engaged. The top-center readout is a **scrolling decision log** (`aiPilotStore.decisionLog`, newest-first, capped): 2 rows, hover expands to 5, scroll for the whole session, clears on reset. `src/ai/trace.ts` logs spawn/kill/escape to the console in dev (`AI_PILOT.trace`; spawns include the sector).
- **Request budget:** conservative by default — off until engaged, one request in flight, **event-driven cadence** (`pollIntervalMs` checks; decide on target-change/dive + `activeRefreshMs`/`idleRefreshMs` adaptive refresh) under a `minTickIntervalMs` ~2/sec ceiling → ~0.8/sec typical, a `maxEngageMs` ~60s per-engagement cap, `maxRequestsPerEngage` runaway backstop, auto-disable after `maxConsecutiveFailures`. All in `GAME_CONFIG.AI_PILOT`. Sectors apply on `/ai-pilot` too and needed no pilot changes: formations only place spawns, and the pilot already holds position when the board is empty (breathers). The pure `buildPilotState`/`decisionToInput`/`buildGrid` are isolated for unit testing (Vitest is set up - `npm test` - but these three have no tests yet).

## Configuration

Configuration is split across `src/config/`:

**`gameConfig.ts`** - Tunable game values:
- Player speed and bounds
- Bullet speed and fire rate
- Enemy spawn rate and speeds (the sector-1 values)
- `SECTORS`: the difficulty ramp per sector (invader count + cap, spawn-interval decay + floor, approach / dive speed growth + caps), formations (first sector, chance + cap, column / wedge delays, `gapMargin`), `maxConcurrent`, `cleanBonusPerSector`, `breatherMs`, `introMs`, and `mix` (invader-type weights by sector - starting values to tune)
- `ENEMY_FIRE`: bolt speed, cadence (interval, per-sector decay, floor), per-invader cooldown, telegraph, the z window an invader may fire from, max bolts in flight, bolt/ring sizes and colour
- `ATMOSPHERE`: fade rate, nebula drift and the list of per-sector looks (nebula hue + tint, fog, rim and accent light colours); `BACKDROP` (planets, shooting stars); `LIGHTING` (environment / key / ambient strength on the ships); `BLOOM`, `VIGNETTE`, `CHROMATIC_ABERRATION` for the post-processing pass
- Scoring: `POINTS_PER_ENEMY` and the `SCORING` block (kills per multiplier tier, cap, intercept bonus, kill-explosion pitch step/ceiling, HUD badge threshold and STREAK LOST duration)
- Colors, sizes, etc.

**`shipConfigs.ts`** - Per-ship configuration:
- Transform (scale, rotation, position offset)
- Hitbox dimensions
- Engine mounts (drive the EnginePropulsion flame shaders)

**`enemyConfigs.ts`** - Per-invader configuration (transform, hitbox, explosion color)

Play bounds are NOT fixed: `PlayAreaManager` intersects the designed `PLAYER_BOUNDS` with the visible frustum at the player plane, so portrait/mobile viewports get a tall, thin play area automatically. Player movement and enemy spawns read `playAreaStore`, not the config directly. Sector plans store positions as fractions of that corridor and formations are fitted to its width (pattern 14), so the same sector works at 20 units wide and at ~6.4.

## Controls

**Keyboard:** WASD/Arrows move · Space fires · double-tap Left/Right barrel-rolls (invincible dodge) · Enter starts/pauses/resumes/restarts · **P** toggles the AI pilot — but only on the hidden `/ai-pilot` route (`/api/pilot` is served in dev by a Vite middleware, so plain `npm run dev` works)

**Touch** (coarse-pointer devices only, during gameplay): joystick bottom-right (double-flick = barrel roll) · hold-to-fire bottom-left · pause top-right. START GAME requests fullscreen on mobile (iPhone Safari lacks the API - standalone home-screen launch is its fullscreen path).

## Asset Sourcing

CC0 audio/textures came from OpenGameArt (direct file URLs work with curl; kenney.nl's downloads are JS-gated). Keep the attribution files in `public/models/`, `public/sounds/`, `public/textures/`, `public/hdri/` AND the in-game CREDITS screen (`src/ui/CreditsScreen.tsx`) updated when adding assets. Don't assume GLB node structure is uniform across files — both `ShipModel` and `InvaderModel` use drei `<Clone object={scene}>` for that reason.

## Deployment (Vercel)

Live at <https://space-assault.vercel.app/>; push-to-main deploys prod. `vercel.json` sets `Cache-Control: immutable, max-age=1y` on `/models`, `/sounds`, `/textures`, `/hdri`. These paths are NOT content-hashed — when replacing an asset, RENAME the file (e.g. `nebula2.webp`), or returning visitors keep the stale cached copy for a year. Vite-hashed JS/CSS and index.html use Vercel defaults and are safe.

The AI pilot's endpoint is a serverless function at `api/pilot.ts` (self-contained; no shared helper file). Set `TYPESAFE_API_KEY` in the Vercel project's Environment Variables (server-side only) for it to work in prod. Locally, `npm run dev` serves `/api/pilot` via a Vite dev middleware, so no `vercel dev` is required.

`/api/pilot` has no login, so it guards itself (all exported pure functions in `api/pilot.ts`, tested in `src/ai/pilotApi.test.ts` - not in `/api`, where every file becomes a function): same-origin only (`Origin` must match `Host` and scheme), a per-instance rate limit (150/min per client, IPv6 by /64; 600 paid calls/min in total, claimed at the moment of spending), and the state rebuilt field by field so only a bounded grid reaches the model. These are a brake, not a budget (in-memory, per warm instance): the durable controls are a Vercel Firewall rate-limit rule and a spend limit on the TypeSafe key. The dev middleware applies the same guards. Check the function compiles the way Vercel compiles it with the `tsc --ignoreConfig ...` line in `docs/TESTING.md`; a change here needs an independent review (owner's global rule).
