/**
 * /api/pilot — TypeSafe (Jev) autopilot decision proxy (production, Vercel).
 *
 * SELF-CONTAINED on purpose: no imports besides erased type-only ones, so there
 * is nothing for the serverless bundler to trace/exclude (an earlier split into
 * an underscore-prefixed helper crashed the function at load in prod). Calls the
 * TypeSafe HTTP API directly with native fetch — a thin proxy needs no SDK.
 *
 * The named `decidePilot` export is reused by the local Vite dev middleware
 * (vite.config.ts). The default export is the Vercel handler.
 *
 * NOTE: built by Vercel, not the app's tsc (tsconfig excludes /api). Keep the
 * response shape in sync with src/ai/types.ts by hand.
 *
 * ABUSE GUARDS (this endpoint spends a paid API key and has no login):
 *  1. Same-origin only: a browser on another site cannot make visitors' browsers
 *     call it. Non-browser clients can forge Origin, so this is not auth.
 *  2. Rate limit per client IP (IPv6 by /64) plus a global cap on paid calls.
 *     Counters live in this instance's memory, so the limit is per warm
 *     instance and resets on a cold start: a brake on bursts, not a hard
 *     budget. A durable cap needs a Vercel Firewall rate-limit rule or a shared
 *     store, plus a spend limit on the TypeSafe key. Known and accepted:
 *     - Fixed windows allow up to twice the limit across a window boundary.
 *     - The global cap fails closed: a caller who forges Origin from several
 *       addresses with valid grids can use it up and lock real players out for
 *       the rest of the minute. That protects the wallet over availability.
 *       Requests that never reach the paid API (rejected grids, missing key)
 *       count against the caller's own allowance only, not the global one.
 *     - Someone with a routed /48 has thousands of /64 keys; for them only the
 *       global cap binds. With about 2,000 of them per minute they can also
 *       fill the client table using requests that cost nothing, after which a
 *       NEW player is refused until the window ends (players already seen in
 *       that window carry on). No paid calls are involved.
 *  3. The state is validated and rebuilt field by field before it is forwarded,
 *     so a request can never cost more than one fixed-size grid.
 * The guards are exported pure functions; tests are in src/ai/pilotApi.test.ts
 * (not next to this file: every file under /api becomes a serverless function).
 */

// Vercel compiles this file against the root tsconfig.json, which sets no
// `types`; since TypeScript 6 that means no @types packages load by default.
// Declare the Node dependency here so `process` and `node:http` always resolve.
/// <reference types="node" />
import type { IncomingMessage, ServerResponse } from 'node:http';

// The two Vercel helper shapes this handler uses, declared locally so the repo
// doesn't need the @vercel/node package just for types (Vercel builds this
// function with its own hosted builder either way).
type VercelRequest = IncomingMessage & { body: unknown };
type VercelResponse = ServerResponse & {
  status: (statusCode: number) => VercelResponse;
  json: (jsonBody: unknown) => VercelResponse;
};

const TYPESAFE_ENDPOINT = 'https://api.typesafe.ai/v1/systemone';

/** Normalized decision returned to the browser (mirrors src/ai/types.ts PilotDecision). */
export interface PilotDecisionResult {
  mode: { choice: string; confidence: number };
  aimHorizontal: { choice: string; confidence: number };
  aimVertical: { choice: string; confidence: number };
}

// ---------------------------------------------------------------------------
// Abuse guards
// ---------------------------------------------------------------------------

/** The snapshot the model is allowed to see (mirrors src/ai/types.ts PilotState). */
export interface PilotStateInput {
  grid: number[][];
  dims: { cols: number; rows: number };
  ship: { col: number; row: number };
}

/** Largest grid accepted. The game sends 11 x 5; this leaves room to retune. */
export const MAX_GRID = { cols: 16, rows: 8 };

/** Per warm instance, per fixed window. A pilot asks at most ~2/sec (120/min). */
export const RATE_LIMIT = {
  windowMs: 60_000,
  perClient: 150,
  global: 600,
  maxClients: 2000,
};

function isIntIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

/**
 * Validate the request's `state` and rebuild it from known fields only.
 * Returns null for anything that is not exactly a grid snapshot: unknown keys
 * are dropped, sizes are bounded, and every cell must be an integer 0..9, so
 * nothing else from the request body can reach the model.
 */
export function sanitizeState(input: unknown): PilotStateInput | null {
  if (input === null || typeof input !== 'object') return null;
  const { grid, dims, ship } = input as Record<string, unknown>;

  if (dims === null || typeof dims !== 'object') return null;
  const { cols, rows } = dims as Record<string, unknown>;
  if (!isIntIn(cols, 1, MAX_GRID.cols) || !isIntIn(rows, 1, MAX_GRID.rows)) return null;

  if (ship === null || typeof ship !== 'object') return null;
  const { col, row } = ship as Record<string, unknown>;
  if (!isIntIn(col, 0, cols - 1) || !isIntIn(row, 0, rows - 1)) return null;

  if (!Array.isArray(grid) || grid.length !== rows) return null;
  // Indexed loops bounded by rows/cols (not for...of): the walk can never be
  // longer than the validated size, whatever the caller's arrays claim to be
  const cleanGrid: number[][] = [];
  for (let r = 0; r < rows; r++) {
    const line: unknown = (grid as unknown[])[r];
    if (!Array.isArray(line) || line.length !== cols) return null;
    const cleanLine: number[] = [];
    for (let c = 0; c < cols; c++) {
      const cell: unknown = (line as unknown[])[c];
      if (!isIntIn(cell, 0, 9)) return null;
      cleanLine.push(cell);
    }
    cleanGrid.push(cleanLine);
  }

  return { grid: cleanGrid, dims: { cols, rows }, ship: { col, row } };
}

/**
 * True when the request came from a page served by this same origin.
 * Browsers attach Origin to every POST made by script and do not let a page
 * change it, so a missing or foreign Origin is not our game. `Sec-Fetch-Site`,
 * when the browser sends it, must agree.
 *
 * @param host   the request's Host header (never X-Forwarded-Host: a proxy
 *               in front of someone else's domain could set that)
 * @param scheme how this request reached us: 'https' on Vercel, 'http' on the
 *               local dev server. The Origin's scheme must be the same.
 */
export function isSameOrigin(
  origin: string | undefined,
  host: string | undefined,
  secFetchSite: string | undefined,
  scheme: 'http' | 'https'
): boolean {
  if (!origin || !host) return false;
  if (secFetchSite !== undefined && secFetchSite !== 'same-origin') return false;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.protocol !== `${scheme}:`) return false;
  return parsed.host.toLowerCase() === host.trim().toLowerCase();
}

/** Expand an IPv6 address to its 8 groups, or null if it is not one. */
function ipv6Groups(address: string): string[] | null {
  const halves = address.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...tail];
  if (!groups.every((group) => /^[0-9a-f]{1,4}$/i.test(group))) return null;
  return groups.map((group) => parseInt(group, 16).toString(16));
}

/**
 * The key a client is rate-limited under: its IPv4 address, or the /64 prefix
 * of its IPv6 address (one subscriber usually holds a whole /64, so limiting
 * single IPv6 addresses is no limit at all). Anything unparseable shares the
 * 'unknown' bucket, so garbage cannot mint fresh keys.
 */
export function clientKey(rawAddress: string | undefined): string {
  if (!rawAddress) return 'unknown';
  let address = rawAddress.trim().toLowerCase();

  // [v6]:port or [v6]
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(address);
  if (bracketed) address = bracketed[1];
  // drop an IPv6 zone id (fe80::1%eth0)
  address = address.split('%')[0];

  // IPv4, optionally with a port, optionally IPv4-mapped (::ffff:1.2.3.4)
  const v4 = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::\d+)?$/.exec(address);
  if (v4) {
    const octets = v4.slice(1, 5).map(Number);
    return octets.every((octet) => octet <= 255) ? `v4:${octets.join('.')}` : 'unknown';
  }

  const groups = ipv6Groups(address);
  return groups ? `v6:${groups.slice(0, 4).join(':')}` : 'unknown';
}

export interface RateVerdict {
  ok: boolean;
  /** Seconds until the window resets (only meaningful when ok is false) */
  retryAfterSec: number;
}

/**
 * Fixed-window counter with two budgets per window:
 * - `perClient` requests per key, counted by take() for every request it
 *   admits, valid or not (so junk only ever costs its sender);
 * - `global` paid calls in total, counted by spend() just before the upstream
 *   request, so only real spending can exhaust it. spend() itself refuses
 *   (returns false) once the budget is gone: the check happens at the moment
 *   of spending, so requests that were admitted earlier cannot overshoot it.
 * take() refuses once either is used up. Memory is bounded: the table is
 * cleared each window and never holds more than `maxClients` keys, and when it
 * is full a new client is refused rather than let through.
 */
export function createRateLimiter(limits: typeof RATE_LIMIT) {
  // The first window opens at the first request, not at time zero
  let windowStart: number | null = null;
  let total = 0;
  const counts = new Map<string, number>();

  return {
    take(key: string, now: number): RateVerdict {
      if (windowStart === null || now - windowStart >= limits.windowMs || now < windowStart) {
        windowStart = now;
        total = 0;
        counts.clear();
      }
      const retryAfterSec = Math.max(1, Math.ceil((windowStart + limits.windowMs - now) / 1000));
      const used = counts.get(key) ?? 0;
      const tableFull = used === 0 && counts.size >= limits.maxClients;
      if (total >= limits.global || used >= limits.perClient || tableFull) {
        return { ok: false, retryAfterSec };
      }
      counts.set(key, used + 1);
      return { ok: true, retryAfterSec };
    },
    /**
     * Claim one paid upstream call from the global budget. Returns false, and
     * claims nothing, when the budget for this window is already spent.
     */
    spend(): boolean {
      if (total >= limits.global) return false;
      total++;
      return true;
    },
  };
}

// One limiter per warm function instance (module scope survives between calls)
const limiter = createRateLimiter(RATE_LIMIT);

/** First value of a header that Node may hand over as a string or a list. */
function header(req: IncomingMessage, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

// State shape: { grid: number[][], dims: {cols,rows}, ship: {col,row} }.
// `grid` is rows from top (0) to bottom; each number is an enemy's imminence
// (0 = empty, 9 = about to reach and pass the ship). Only the ship moves.
const questions = {
  mode: {
    type: 'choice',
    instructions:
      'You pilot a ship on a 2D grid. In `grid`, each number is an enemy\'s imminence (9 = about to reach and get PAST the ship; 0 = empty). `ship` is your cell {col,row}. Should you attack or evade? Choose "evade" ONLY as a last resort — when an enemy with imminence 8 or 9 sits in the ship\'s own column (same col), about to collide. Otherwise choose "attack".',
    criteria: {
      attack: 'No enemy is about to collide — keep hunting the invaders.',
      evade: 'An enemy is about to reach the ship in its column — dodge now.',
    },
  },
  aim_horizontal: {
    type: 'choice',
    instructions:
      "Move toward the most urgent enemy in `grid` (the highest number; if tied, the one nearest the ship). Compare that enemy's column to ship.col.",
    criteria: {
      left: "The target enemy's column is less than ship.col (it is to the left).",
      center: 'The target enemy is in the same column as the ship.',
      right: "The target enemy's column is greater than ship.col (it is to the right).",
    },
  },
  aim_vertical: {
    type: 'choice',
    instructions:
      "Move toward the most urgent enemy's ROW. IMPORTANT: row 0 is the TOP of the grid, so moving UP means a SMALLER row number. Compare the target enemy's row to ship.row.",
    criteria: {
      up: "The target enemy's row is less than ship.row (higher up, smaller row number).",
      center: 'The target enemy is in the same row as the ship.',
      down: "The target enemy's row is greater than ship.row (lower down, larger row number).",
    },
  },
  // NOTE: no "fire" question — the pilot is always-be-shooting, so firing is decided in code.
};

interface ChoiceAnswer {
  choice: string;
  confidence: number;
}

/** Ask Jev the three questions over `state` and return a normalized decision. */
export async function decidePilot(
  state: unknown,
  apiKey: string
): Promise<PilotDecisionResult> {
  // Never forward the caller's object as-is (also guards the dev middleware)
  const cleanState = sanitizeState(state);
  if (!cleanState) throw new Error('Invalid pilot state');

  const res = await fetch(TYPESAFE_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ state: cleanState, model: 'jev-latest', questions }),
    signal: AbortSignal.timeout(5000),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`TypeSafe ${res.status}: ${detail.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    answers: {
      mode: ChoiceAnswer;
      aim_horizontal: ChoiceAnswer;
      aim_vertical: ChoiceAnswer;
    };
  };
  const a = data.answers;

  return {
    mode: { choice: a.mode.choice, confidence: a.mode.confidence },
    aimHorizontal: {
      choice: a.aim_horizontal.choice,
      confidence: a.aim_horizontal.confidence,
    },
    aimVertical: {
      choice: a.aim_vertical.choice,
      confidence: a.aim_vertical.confidence,
    },
  };
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  // 1. Only our own page may call this. Checked first and without touching
  //    the limiter, so a hostile page cannot burn a visitor's allowance.
  const scheme = header(req, 'x-forwarded-proto') === 'http' ? 'http' : 'https';
  if (
    !isSameOrigin(header(req, 'origin'), header(req, 'host'), header(req, 'sec-fetch-site'), scheme)
  ) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  // 2. Rate limit before doing any work. Vercel overwrites x-real-ip /
  //    x-forwarded-for with the connecting client's address, so the caller
  //    cannot choose its own key there.
  const address =
    header(req, 'x-real-ip') ??
    header(req, 'x-forwarded-for')?.split(',')[0] ??
    req.socket?.remoteAddress;
  const verdict = limiter.take(clientKey(address), Date.now());
  if (!verdict.ok) {
    res.setHeader('Retry-After', String(verdict.retryAfterSec));
    res.status(429).json({ error: 'Too many requests' });
    return;
  }

  // 3. Only a well-formed grid snapshot goes any further. Reading the body
  //    can itself throw (the platform parses it lazily), which is also a 400.
  let state: PilotStateInput | null;
  try {
    state = sanitizeState((req.body as { state?: unknown } | undefined)?.state);
  } catch {
    state = null;
  }
  if (!state) {
    res.status(400).json({ error: 'Missing or invalid "state" in request body' });
    return;
  }

  const apiKey = process.env.TYPESAFE_API_KEY;
  if (!apiKey) {
    res.status(500).json({ error: 'TYPESAFE_API_KEY is not configured on the server' });
    return;
  }

  // 4. From here on it costs money: claim it from the global budget. Claimed
  //    before the call is made (not after it answers), so requests in flight
  //    at the same time cannot all slip under the cap.
  if (!limiter.spend()) {
    res.setHeader('Retry-After', String(verdict.retryAfterSec));
    res.status(429).json({ error: 'Too many requests' });
    return;
  }

  try {
    const decision = await decidePilot(state, apiKey);
    res.status(200).json(decision);
  } catch (err) {
    console.error('[pilot] upstream error', err);
    res.status(502).json({ error: 'AI pilot upstream error' });
  }
}
