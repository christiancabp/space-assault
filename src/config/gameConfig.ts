/**
 * Game Configuration Constants
 *
 * All tunable game parameters in one place.
 * Adjust these values to balance gameplay.
 */

export const GAME_CONFIG = {
  // ============================================
  // GAME CLOCK
  // ============================================
  // Longest step the game clock takes in one frame (seconds). A stalled tab or
  // a 5 fps frame is played back as slow motion instead of one giant jump.
  MAX_FRAME_DELTA: 0.1,

  // ============================================
  // PLAYER SETTINGS
  // ============================================
  PLAYER_SPEED: 12,                    // Units per second
  PLAYER_START_LIVES: 3,
  PLAYER_INVULN_MS: 1500,              // Invulnerability after a hit (game time, so it holds through pause)
  PLAYER_Z: 0,                         // Player's fixed Z position

  // Player movement boundaries (X and Y)
  PLAYER_BOUNDS: {
    minX: -10,
    maxX: 10,
    minY: 0.5,                         // Don't go below "ground"
    maxY: 8,                           // Don't go too high
  },

  // Ship tilt animation (roll/pitch when moving)
  PLAYER_TILT: {
    maxRoll: 0.5,                      // ~23 degrees max roll (Z-axis)
    maxPitch: 0.3,                    // ~14 degrees max pitch (X-axis)
    easeInSpeed: 12,                   // Fast snap into the roll
    easeOutSpeed: 3,                   // Slow ease back to neutral
  },

  // Double-tap barrel roll
  BARREL_ROLL: {
    doubleTapThreshold: 300,           // ms window to detect double-tap
    duration: 600,                     // ms for full 360° roll
    shiftDistance: 4,                  // units to shift left/right during roll
  },

  // ============================================
  // BULLET SETTINGS
  // ============================================
  BULLET_SPEED: 40,                    // Units per second (fast!)
  PLAYER_FIRE_RATE: 120,               // Milliseconds between shots
  BULLET_DESPAWN_Z: -50,               // Remove bullets past this Z

  // Bullet size (small cubes)
  BULLET_SIZE: { x: 0.1, y: 0.1, z: 0.4 },

  // ============================================
  // ENEMY SETTINGS
  // ============================================
  ENEMY_SPAWN_Z: -45,                  // Where enemies appear
  ENEMY_APPROACH_SPEED: 4,             // Slow approach (Galaga style) - sector 1; SECTORS scales it
  ENEMY_ATTACK_SPEED: 15,              // Fast dive attack - sector 1; SECTORS scales it
  ENEMY_SPAWN_INTERVAL: 1500,          // Milliseconds between spawns - sector 1; SECTORS shortens it
  ENEMY_ATTACK_TRIGGER_Z: -12,         // Switch to attack phase at this Z

  // Enemy spawn X range (random position)
  ENEMY_SPAWN_X_RANGE: { min: -10, max: 10 },

  // Enemy spawn Y range (vertical variety)
  ENEMY_SPAWN_Y_RANGE: { min: 1, max: 6 },

  // Enemy size
  ENEMY_SIZE: { x: 1.2, y: 1.2, z: 1.2 },

  // ============================================
  // SECTORS (numbered waves; rules in src/game/sectorPlan.ts, flow in sectorDirector.ts)
  // ============================================
  // Everything is a function of the sector number n (1-based). Sector 1 is
  // the plain values above: 8 single invaders, 1500 ms apart, speeds 4 / 15.
  SECTORS: {
    baseEnemies: 8,                    // Invaders in sector 1
    enemiesPerSector: 2,               // Added per sector after that
    maxEnemies: 30,                    // Cap on a sector's invader count (reached at sector 12)

    spawnIntervalDecay: 0.92,          // ENEMY_SPAWN_INTERVAL is multiplied by this per sector
    minSpawnIntervalMs: 600,           // Floor for that interval (reached at sector 12)

    approachGrowth: 0.06,              // Approach speed gains this fraction per sector
    maxApproachScale: 1.75,            // Cap on the approach-speed factor (7 units/s)
    attackGrowth: 0.04,                // Dive speed gains this fraction per sector
    maxAttackScale: 1.4,               // Cap on the dive-speed factor (21 units/s)

    formationsFromSector: 3,           // Sectors before this spawn single invaders only
    baseFormationChance: 0.2,          // Chance a spawn is a formation, in the first formation sector
    formationChanceGrowth: 0.1,        // Added per sector after that
    maxFormationChance: 0.6,           // Cap on that chance (reached at sector 7)
    columnDelayMs: 400,                // Gap between the invaders of a column
    wedgeRankDelayMs: 350,             // Gap between the ranks of a wedge (point first)
    gapMargin: 0.6,                    // A group must leave (ship width + 2 x this) of the corridor free

    // Invaders alive at once. Every invader rewrites the whole enemy array
    // each frame, so this bounds the per-frame cost; a due spawn waits for room.
    maxConcurrent: 14,

    cleanBonusPerSector: 500,          // x n for clearing sector n with no invader escaping
    breatherMs: 3000,                  // Quiet time after a sector is cleared (game time)
    introMs: 1600,                     // How long the SECTOR n banner stays up (game time)

    // Which invader a spawn uses, as weights, by sector (the last entry whose
    // fromSector is <= n applies). Starting values for the owner to tune:
    // today the types differ only in looks and hitbox. The boss is never spawned.
    mix: [
      { fromSector: 1, weights: { invader5: 60, invader1: 30, invader3: 10 } },
      { fromSector: 3, weights: { invader5: 40, invader1: 35, invader3: 25 } },
      { fromSector: 6, weights: { invader5: 25, invader1: 35, invader3: 40 } },
    ],
  },

  // ============================================
  // BOUNDARIES
  // ============================================
  DESPAWN_Z: 8,                        // Remove entities past player
  PLAY_AREA_DEPTH: 50,                 // Total playable depth

  // ============================================
  // SCORING
  // ============================================
  POINTS_PER_ENEMY: 100,

  // Streak multiplier + intercept bonus (rules in src/systems/scoring.ts).
  // No combo timer on purpose: a streak only ends on a leak or a hit, so it
  // plays the same on a wide desktop field and in the narrow portrait corridor.
  SCORING: {
    killsPerTier: 4,                   // Consecutive kills per multiplier step (4th kill pays x2)
    maxMultiplier: 8,                  // Multiplier cap (reached on the 28th kill)
    interceptMultiplier: 2,            // Extra factor for killing an invader that is already diving
    pitchStepPerTier: 0.05,            // Explosion playback rate added per multiplier step above x1
    maxPitchRate: 1.35,                // Ceiling for that playback-rate factor
    badgeMinMultiplier: 2,             // HUD badge shows from this multiplier up; losing less is not "a streak"
    streakLostMs: 1200,                // How long the STREAK LOST notice stays up
  },

  // ============================================
  // CAMERA
  // ============================================
  CAMERA: {
    position: { x: 0, y: 8, z: 10 },  // Behind and above player
    fov: 70,                           // Field of view
    lookAt: { x: 0, y: 0, z: -15 },    // Look forward into play area
  },

  // ============================================
  // VISUAL / COLORS (Minimalist Sci-Fi)
  // ============================================
  COLORS: {
    player: '#ffffff',                 // White
    enemy: '#4a9eff',                  // Blue
    bullet: '#ff4444',                 // Red
    bulletEmissive: '#ff0000',
    stars: '#ffe65a',
  },

  // ============================================
  // STAR FIELD
  // ============================================
  STARS: {
    spread: { x: 80, y: 40, z: 100 },  // Star field dimensions
    resetZ: -100,                      // Where stars reset when passing camera
    despawnZ: 30,                      // When to reset stars
    twinkleSpeed: 3.5,                 // Per-star brightness oscillation rate
    // Parallax layers: far/slow/small behind near/fast/large
    layers: [
      { count: 650, speed: 16, sizeMin: 0.4, sizeMax: 1.0, brightness: 0.55 },
      { count: 300, speed: 32, sizeMin: 0.9, sizeMax: 2.2, brightness: 1.0 },
    ],
  },

  // ============================================
  // EXPLOSIONS
  // ============================================
  EXPLOSIONS: {
    particleCount: 60,                 // Particles per burst (pool size)
    lifetime: 0.7,                     // Seconds until burst is removed
    speedMin: 4,                       // Particle radial speed range
    speedMax: 14,
    sizeMin: 6,                        // Point size range (screen-space px at ref depth)
    sizeMax: 16,
    coreColor: '#fff3c0',              // Hot center flash
    drag: 2.5,                         // Velocity damping over life
  },

  // ============================================
  // SCREEN SHAKE (trauma-based: shake = trauma²)
  // ============================================
  SCREEN_SHAKE: {
    maxOffset: 0.45,                   // Max positional shake (units) at trauma=1
    maxRoll: 0.06,                     // Max camera roll (radians) at trauma=1
    frequency: 22,                     // Shake oscillation speed
    decayPerSecond: 1.4,               // Trauma lost per second
    traumaPerKill: 0.22,               // Added when a bullet destroys an enemy
    traumaPerHit: 0.6,                 // Added when the player is hit
  },

  // ============================================
  // AUDIO
  // ============================================
  AUDIO: {
    masterVolume: 0.8,
    sfxVolume: 0.9,
    musicVolume: 0.45,
    pauseDuck: 0.3,                    // Music volume multiplier while paused
    pitchVariance: 0.12,               // ± random playback-rate variation on SFX
  },

  // ============================================
  // UI / FEEDBACK
  // ============================================
  UI: {
    invulnBlinkHz: 8,                  // Ship visibility strobe rate while invulnerable
    damageFlashMs: 350,                // Red flash duration on life lost
    floaterLifetimeMs: 900,            // "+100" floater lifetime
    floaterRise: 2.2,                  // World units the floater drifts up

    // Cinematic menu camera (drifts here while on the menu)
    MENU_CAMERA: {
      position: { x: 0, y: 3.2, z: 11 },
      lookAt: { x: 0, y: 1.8, z: -12 },
      driftX: 1.4,                     // Lissajous drift amplitude
      driftY: 0.6,
      blendSpeed: 1.6,                 // Menu<->gameplay pose ease rate
    },
  },

  // ============================================
  // BLOOM POST-PROCESSING
  // ============================================
  BLOOM: {
    intensity: 2.5,
    luminanceThreshold: 0.4,           // Only colors brighter than this glow
    luminanceSmoothing: 0.25,
    mipmapBlur: true,
  },

  // ============================================
  // AI PILOT (TypeSafe / Jev autopilot)
  // ============================================
  // A toggleable autopilot that plays the game in real time. Each "tick" a
  // compact 2D-plane snapshot is sent to the /api/pilot serverless proxy, which
  // asks Jev four parallel questions; the returned decision is executed every
  // frame until the next one arrives. See docs/superpowers/specs/.
  AI_PILOT: {
    toggleKey: 'KeyP',               // Keyboard toggle for the autopilot
    endpoint: '/api/pilot',          // Same-origin serverless proxy
    aiSpeedScale: 0.5,               // Ship moves at this fraction of PLAYER_SPEED under AI (finer aim, less overshoot)
    vernierRange: 4,                 // Within this 2D distance to the target, code fine-steers to its exact x/y
    vernierGain: 2,                  // Proportional gain for the vernier (smaller = snappier, larger = gentler)
    holdDeadzone: 0.5,               // Once within this of the target's x/y, HOLD (do nothing) — no jitter/overshoot
    moveConfidence: 0.55,            // aim Choice below this confidence => hold (center)
    evadeConfidence: 0.6,            // mode=evade below this confidence => stay attacking
    gridCols: 11,                    // Enemy-tracking grid width (columns)
    gridRows: 5,                     // Enemy-tracking grid height (rows)
    requestTimeoutMs: 1000,          // Abort a decision tick that exceeds this
    // Cadence is EVENT-DRIVEN (see AiPilotController): the model is only asked when
    // something meaningful changes (front target killed/replaced, an invader starts
    // diving) or on an adaptive safety refresh — not on a fixed timer. Steady-state
    // aiming is all code (target lock + vernier), so most ticks make zero requests.
    minTickIntervalMs: 500,          // Rate CEILING — never decide faster than this (~2/sec max)
    pollIntervalMs: 120,             // How often to check for a decision-worthy event (cheap, no network)
    activeRefreshMs: 450,            // Re-decide at least this often WHILE an invader is diving (keeps evade timely)
    idleRefreshMs: 2000,             // Re-decide at most this rarely when the board is calm (safety net)
    maxEngageMs: 60000,              // Auto-disengage after this long engaged at a time (~60s). Re-press P to continue.
    maxRequestsPerEngage: 1000,      // Far runaway backstop (the time cap above normally fires first).
    maxConsecutiveFailures: 5,       // Auto-disable the pilot after this many failed ticks
    failureBackoffMs: 300,           // Extra wait after a failed tick before retrying
    trace: true,                     // TEMP: log enemy spawn/kill/escape events to the console for study
  },
} as const;

// Type helper for accessing config
export type GameConfig = typeof GAME_CONFIG;
