# Space Assault

A 3D space shooter built with React Three Fiber. Galaga-style gameplay — pick a ship, blast waves of classic Space Invaders, survive the dive attacks.

Plays on desktop (keyboard) and phones/tablets (touch controls, adaptive play area).

## Play

```bash
npm install
npm run dev
```

Open <http://localhost:5173>. To play on your phone during development, run `npm run dev -- --host` and open your machine's LAN IP.

## Controls

### Keyboard

| Key | Action |
| --- | ------ |
| W A S D / Arrow keys | Move ship |
| Space | Fire |
| Double-tap Left/Right | Barrel roll (invincible dodge) |
| Enter | Start / Pause / Resume / Restart |
| P | Toggle AI Pilot (TypeSafe autopilot) during play |

### Touch (phones & tablets)

| Control | Action |
| ------- | ------ |
| Joystick (bottom-right) | Move ship — double-flick left/right to barrel roll |
| FIRE button (bottom-left) | Hold to fire |
| ❚❚ button (top-right) | Pause |

Starting the game goes fullscreen on Android/iPad. On iPhone, use Safari's **Add to Home Screen** and launch from the icon for fullscreen play.

## Scoring

An invader is worth 100 points, times your streak multiplier.

- **Streak** — consecutive kills. It ends when an invader leaks past the ship or the ship is hit. There is no timer: a streak never runs out on its own.
- **Multiplier** — goes up one step every 4 kills in a row: kills 1-3 pay ×1, the 4th pays ×2, the 8th ×3, up to ×8 from the 28th kill on. The HUD shows it next to the score from ×2, and the explosions rise in pitch as it climbs.
- **Intercept** — shooting an invader after it has started its dive pays double on top of the multiplier (an intercept at ×2 is worth 400).

The game-over screen shows the run's kills, best streak and the sector reached. The numbers are in `GAME_CONFIG.SCORING` (`src/config/gameConfig.ts`); the rules are in `src/systems/scoring.ts`.

## Sectors

A run is a series of numbered sectors. Each one has a set number of invaders; shoot or outlast them all and you get **SECTOR CLEAR**, a 3-second breather, then the next sector.

- **Ramp** — sector 1 is 8 invaders, one every 1.5 s. Each sector after that adds 2 invaders (up to 30), shortens the gap between spawns by 8% (down to 0.6 s) and speeds the invaders up a little (approach +6% a sector up to ×1.75, dive +4% up to ×1.4).
- **Formations** — from sector 3 some spawns are a small group instead of a single invader: a **row** with one lane left open, a **column** in one lane, a **wedge** with the point first, or **flanks** on both edges. They get more likely each sector (20% up to 60%). Invaders still only fly straight at you, and a group always leaves a gap wider than your ship, on a narrow phone screen too (the group is thinned out until it does).
- **Perfect bonus** — clear sector *n* without letting an invader past and you get 500 × *n* points (**PERFECT**). Getting hit doesn't cost you the bonus; the streak multiplier doesn't apply to it.
- **Invader mix** — the later the sector, the more of the wider invaders.

The HUD shows the current sector. Never more than 14 invaders are on screen at once: a spawn that doesn't fit waits. The numbers are in `GAME_CONFIG.SECTORS`; the rules are in `src/game/sectorPlan.ts` (what a sector contains) and `src/game/sectorDirector.ts` (when it spawns, clears and moves on).

## Enemy fire

Invaders shoot back, one slow bolt at a time. The invader about to fire glows amber for half a second; then a glowing orb travels straight down its lane, and a thin glowing ring on your own plane shows where it will cross, lighting up your ship as the bolt closes in. Leave the lane, or barrel-roll through it. Shoot the glowing invader in time and the shot never happens. Shots come more often in later sectors. Details and numbers: [docs/GAMEPLAY.md](docs/GAMEPLAY.md#enemy-fire).

## Atmosphere

Every sector has its own look: the nebula, fog and coloured lights fade slowly to a new palette as each sector starts (teal, midnight blue, violet, seafoam, green, then round again). They are all cool and dim on purpose, and amber is reserved for enemy fire, so a bolt stands out against all of them. The nebula drifts slowly, a distant planet grows as the ship flies toward and past it, and now and then a shooting star crosses the sky.

## Features

- 9 selectable ships (Milano, TIE Fighter, Planet Express, Starship, and more) with animated engine-flame shaders
- Classic Space Invaders as 3D enemy models (slow approach, then fast dive)
- Numbered sectors with a difficulty ramp, formations, a breather between sectors and a perfect-clear bonus
- Invaders that shoot back: telegraphed, slow, straight-line bolts with a landing ring
- Streak multiplier and intercept bonus
- Neon-arcade visuals: bloom, vignette and edge colour-fringe post-processing, shader-based particle explosions, twinkling parallax star field, a drifting nebula backdrop that changes colour each sector, distant planets and shooting stars
- Trauma-based screen shake, damage flash, invulnerability blink, score floaters, low-lives warning
- Sound effects and music with independent volume/mute controls (persisted)
- Cinematic main menu with the selected ship idling live in the scene
- Loading screen, pause/resume, score + lives HUD
- Adaptive play area: portrait phones get a tall, thin corridor — the ship never leaves the screen
- **AI Pilot (experimental):** press `P` to let a TypeSafe (Jev) model fly the ship in real time — it hunts invaders and barrel-rolls to dodge as a last resort, with a live HUD readout of its decisions

## AI Pilot (TypeSafe)

> **Hidden feature:** the AI pilot only appears at the **`/ai-pilot`** route (e.g. `localhost:5173/ai-pilot` or `space-assault.vercel.app/ai-pilot`). On any other path the game plays normally with no trace of it.

Press **P** in-game (or the on-screen **AI PILOT** button) to hand control to an AI pilot powered by [TypeSafe](https://typesafe.ai)'s Jev model. It hunts invaders, aims, and barrel-rolls to dodge — playing the game for you in real time.

> 📖 **Full deep-dive** (architecture, the TypeSafe request/response and how the decision maps to the game, grid-based target lock, and how we drove accuracy from ~50% to zero escapes): **[docs/AI_PILOT.md](docs/AI_PILOT.md)**.

### How it works

A small real-time control loop around Jev:

1. **The board is a matrix.** Enemies keep their spawn x/y and only fly toward you (in z), so from behind the ship it's a 2D grid where only the ship moves. The game bins the playfield into an 11×5 grid; each enemy's distance becomes an *imminence* score (1 = far, 9 = about to reach you). That grid is exactly what the model sees — and what the "AI VIEW" mini-map draws.
2. **The model decides strategy — only when the board changes (~1×/sec).** One request asks Jev three typed questions over the grid: **attack or evade**, and **which way** to move toward the most urgent invader. It's event-driven (a kill, a new dive, …), not polled on a timer, so it makes far fewer calls.
3. **Code lands the shot (every frame).** The model's left/right/up/down is coarse, so a per-frame *vernier* steers precisely onto the target invader's exact position once the ship is close — this is what makes it hit reliably instead of spraying near-misses.
4. **Always be shooting.** While engaged the ship holds the trigger down, just like a human leaving the fire button pressed.

The HUD shows the live decision and an **ENEMY** score (+10 per invader that escapes past you). When you die, the **Game Over** screen reports session stats: kills vs escapes, kill rate, decisions/sec, requests/sec, and time engaged.

### Run it locally

The pilot needs a TypeSafe API key, which must stay server-side. In local dev, `npm run dev` serves the `/api/pilot` endpoint via a Vite middleware — no extra tooling required:

```bash
cp .env.example .env.local        # then paste your TypeSafe key into .env.local
npm run dev                       # game + /api/pilot on http://localhost:5173
```

Then open <http://localhost:5173>, start a game, and press **P**.

> The key is read only by the dev server (and, in production, the serverless function) — it is never bundled into the browser. With no key in `.env.local`, the pilot button simply reports an error and normal play is unaffected.

### Deploy (production)

In production the endpoint is a Vercel serverless function (`api/pilot.ts`). Set `TYPESAFE_API_KEY` in the Vercel project's **Environment Variables**; it ships automatically with the app.

### Request budget

Deliberately conservative: off until you engage, one request in flight, and **event-driven** — it only asks the model when the board changes (front target killed/replaced, an invader diving), so it typically runs at **~0.8 requests/sec** (capped at ~2/sec by `minTickIntervalMs`). Plus a ~60s per-engagement cap (re-press P to keep going), a runaway backstop, and auto-disable on repeated failures; it also stops on death, toggle-off, or the tab going hidden. All knobs live in `GAME_CONFIG.AI_PILOT`.

## Tech Stack

- **React 19** + **TypeScript** + **Vite**
- **React Three Fiber** / **Drei** — React renderer for Three.js
- **@react-three/postprocessing** — bloom, vignette, chromatic aberration
- **Vitest** — unit tests for the game's pure logic
- **Zustand** — state management (with `persist` for settings)
- **Web Audio API** — SFX/music buses (no audio library)

## Documentation

| Read this | For |
|---|---|
| [docs/GAMEPLAY.md](docs/GAMEPLAY.md) | The rules of the game and every number you can tune |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the code is organised, what happens in one frame, and the reusable pieces |
| [docs/TESTING.md](docs/TESTING.md) | Unit-test conventions and how to drive the game in the browser |
| [docs/AI_PILOT.md](docs/AI_PILOT.md) | The AI pilot in depth |
| [CLAUDE.md](CLAUDE.md) | Working notes for AI-assisted development |

## Scripts

```bash
npm run dev      # Start dev server (localhost:5173)
npm run build    # Type-check and build for production
npm run preview  # Preview production build
npm run lint     # Run ESLint
npm test         # Run the unit tests (Vitest)
node scripts/measure-glb.mjs [dir]  # Print GLB bounding boxes (for model configs)
```

## Project Structure

```text
src/
├── App.tsx           # Game + UI overlay orchestration
├── ai/               # AI pilot: state snapshot, decision mapping, client, controller
├── audio/            # Web Audio sound manager
├── config/           # gameConfig (tunables), shipConfigs, enemyConfigs
├── effects/          # Explosions, score floaters, engine flames (GLSL), LandingRing
├── entities/         # Player, Enemy, Bullet, Stars, MenuShip
├── game/             # Canvas, Scene, Atmosphere, GameLoop, CameraRig, PlayAreaManager, PostFX, game clock,
│                     # sectors (sectorPlan, sectorDirector, sectorRuntime), enemy fire, resetRun
├── hooks/            # Keyboard input
├── input/            # Touch input + fullscreen helper
├── invaders/         # Enemy model renderer
├── ships/            # Ship model renderer (config-driven)
├── shipSelector/     # Ship carousel
├── stores/           # Zustand stores (game, player, enemy, bullet, effects, settings, playArea, run)
├── systems/          # Collision detection, scoring rules (streak multiplier, intercept bonus)
├── types/            # TypeScript definitions
└── ui/               # HUD, menus, loading screen, touch controls, audio settings

api/
└── pilot.ts          # Vercel serverless function — TypeSafe proxy (keeps the key server-side);
                      # self-contained, also reused by the Vite dev middleware

docs/                 # Architecture, gameplay + tuning, testing, AI pilot
```

## Tuning

All gameplay values live in `src/config/gameConfig.ts` — player/bullet/enemy speeds, spawn rates, sectors (`SECTORS`: invaders per sector, speed and spawn-rate ramp, formation chance, invader mix, clean bonus, breather), scoring (`SCORING`: kills per multiplier tier, cap, intercept bonus), enemy fire (`ENEMY_FIRE`: bolt speed, cadence, telegraph), the per-sector looks (`ATMOSPHERE`), explosion particles, screen-shake feel, audio defaults, post-processing (`BLOOM`, `VIGNETTE`, `CHROMATIC_ABERRATION`), and UI feedback timings. [docs/GAMEPLAY.md](docs/GAMEPLAY.md) lists every setting with what it changes. Per-model transforms and hitboxes are in `shipConfigs.ts` (ships) and `enemyConfigs.ts` (invaders).

## Credits

All third-party assets are Creative Commons licensed and credited on the in-game CREDITS screen:

- **Ship models** — CC-BY-4.0 via Sketchfab, see [`public/models/ATTRIBUTION.md`](public/models/ATTRIBUTION.md)
- **Invader models** — CC-BY-4.0 by [nitwit.friends](https://sketchfab.com/nitwit.friends) and [alban](https://sketchfab.com/alban) (via Sketchfab), see `src/invaders/InvaderModel.tsx`
- **Sound effects & music** — CC0, see [`public/sounds/ATTRIBUTION.md`](public/sounds/ATTRIBUTION.md)
- **Nebula texture** — CC0 by Screaming Brain Studios, see [`public/textures/ATTRIBUTION.md`](public/textures/ATTRIBUTION.md)
- **Night HDRI** — CC0 by Greg Zaal (Poly Haven), see [`public/hdri/ATTRIBUTION.md`](public/hdri/ATTRIBUTION.md)
