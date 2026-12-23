# Testing

Two layers: unit tests for logic, and a look in the browser for anything that needs a canvas.

```bash
npm test        # unit tests (Vitest)
npm run lint    # ESLint, including the React Compiler rules
npm run build   # type-checks everything (tests included), then bundles
```

All three should pass before a change is done.

## Unit tests

Tests sit next to the code as `*.test.ts`, run in Node, and import `describe`, `it` and `expect` from `'vitest'` (no globals). `vitest.config.ts` is separate from `vite.config.ts` so tests do not load the app's dev middleware.

What is covered is the **pure half** of each system (see the table in [ARCHITECTURE.md](ARCHITECTURE.md#systems)): the game clock, collision math, scoring, the sector plan and director, enemy fire control, atmosphere selection, the landing ring, star wrapping, input helpers, the stores, and the guards of the serverless function.

There is no DOM or canvas test environment. A React component or anything that draws is not unit-tested, so logic worth testing gets pulled out into a pure module first. That is the reason for files like `landingRingPose.ts` and `floaterClass.ts`.

### Conventions

- **Inject randomness and time.** Step functions take `nowMs` and an `rng` argument, so a test can use a fake clock and a seeded or fixed generator.
- **Reset module state in `beforeEach`.** Systems with module-level state export a reset (`resetGameClock`, `resetSectorDirector`, `resetEnemyFire`, `resetCollisionState`).
- **Mock browser-only side effects.** Tests that import `collisionSystem` mock `../audio/soundManager` and `../ai/trace`.
- **Ask whether the test could fail.** For each important behaviour, picture the obvious bug and check a test would catch it. Several tests in this repo exist because a one-line mutation survived the first version.
- **Serverless function tests** live in `src/ai/pilotApi.test.ts`, not in `/api`, because every file under `/api` is deployed as a function. The handler tests import a fresh copy of the module per test so each gets its own rate limiter.

## In the browser

Start the dev server with `npm run dev`. Vite 8 allows one dev process per project: if one is already running, use it.

The game's stores and module-level state can be driven from the console or from a browser automation tool, which is far more reliable than trying to play by timing.

### Getting hold of the game's modules

Import the module the page actually loaded. After a hot reload, Vite serves a changed module under a timestamped URL; importing the plain path gives you a second, disconnected copy.

```js
const loaded = performance.getEntriesByType('resource').map((e) => e.name);
const mod = (path) =>
  import(loaded.filter((u) => u.split('?')[0].endsWith(path)).pop() || path);

const { useGameStore } = await mod('/src/stores/gameStore.ts');
const { gameClock } = await mod('/src/game/gameClock.ts');
```

If a store reads `phase: 'menu'` while the HUD is on screen, you have the wrong copy.

### Useful handles

| To do this | Use |
|---|---|
| Mute before anything plays | `useSettingsStore.setState({ musicMuted: true, sfxMuted: true })` |
| Fast-forward, slow down or freeze play | `gameClock.timeScale = 6` / `0.5` / `0.0001` (set it back to `1`) |
| Jump the look or HUD to a sector | `useRunStore.getState().startSector(4)` |
| Send a shooting star now | `sky.nextStarAt = 0` (`sky` is exported by `src/effects/backdropPlan.ts`) |
| Bring the next planet at once | `sky.planet = null; sky.nextPlanetAt = 0` |
| Hold a planet or star still for a screenshot | Keep resetting its `startedAt`, e.g. `setInterval(() => { if (sky.star) sky.star.startedAt = sky.clock - 0.3 * sky.star.plan.seconds }, 20)` |
| See a planet at a given moment of its pass | Same idea with seconds: `setInterval(() => { if (sky.planet) { sky.planet.startedAt = sky.clock - 120; sky.planet.discLeftAt = null } }, 20)`. Let the backdrop plan the planet itself (a hand-made `sky.planet` gets no colours or ring) |
| Score kills without aiming | `useGameStore.getState().registerKill(false)` |
| Break a streak / lose a life | `useGameStore.getState().enemyEscaped()` / `.loseLife()` |
| Read the board | `useEnemyStore.getState().enemies`, `useBulletStore.getState().bullets` (enemy bolts have `ownerId !== 'player'`) |
| Press keys | `window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft' }))` |

Things that catch people out:

- **A black canvas right after load is normal for a few seconds** (assets are still loading). A canvas that stays black with a healthy frame rate and no errors is a shader writing NaN into the bloom pass; remove the newest effect to confirm.
- **Keyboard listeners mount with the ship**, so dispatch keys after the phase change has rendered.
- **Alternating left and right quickly is a double-tap.** A steering script that overshoots will trigger barrel rolls, and a rolling ship cannot be hit.
- **An automation browser's frame rate is not the game's.** It is often throttled to a few frames per second. Check behaviour and numbers there, not smoothness. The game clamps a frame to 0.1 s of game time, so play slows down instead of skipping.
- **`requestFullscreen` needs a real click**, not a synthetic one.
- **Mobile layout:** check at 390 × 844 and 320 × 568.

### What to look at after a change

| Change | Check |
|---|---|
| Anything in a run's lifecycle | Pause and resume mid-roll and mid-breather; quit to menu and start again; lose the last life and play again |
| HUD or overlays | 390 px and 320 px wide, with a streak badge showing and a two-digit sector; the `/ai-pilot` route |
| Enemy fire, formations, speeds | That a bolt and its ring are visible against every atmosphere, and that a group leaves a gap on a narrow screen |
| Lighting, post-processing, atmosphere | A screenshot per look, before and after; the ship from behind (in play) as well as side-on (menu) |
| A new shader | That the scene is still there while the effect is on screen (see the NaN note above) |
| The serverless function | The Vercel-style compile below, then a preview deployment |

## The serverless function

Vercel compiles `api/pilot.ts` with the project's TypeScript against the root `tsconfig.json`, which is not what `npm run build` checks. This reproduces Vercel's settings locally:

```bash
npx tsc --ignoreConfig --noEmit --target ES2021 --module NodeNext \
  --moduleResolution NodeNext --esModuleInterop api/pilot.ts
```

It catches the failure that matters most: a type that only resolves because of the app's own tsconfig. It does not replace a preview deployment, which is the only way to confirm the headers Vercel sends (`Host`, `x-forwarded-proto`, `x-real-ip`) match what the guards expect. One request to `/api/pilot` from the deployed game is enough; a wrong assumption fails closed, with a 403.
