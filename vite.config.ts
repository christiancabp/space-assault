import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import {
  RATE_LIMIT,
  clientKey,
  createRateLimiter,
  decidePilot,
  isSameOrigin,
  sanitizeState,
} from './api/pilot.ts'

/**
 * Dev-only: serve POST /api/pilot from the Vite dev server so the AI pilot works
 * under `npm run dev` without needing `vercel dev`. Production uses the real
 * serverless function at api/pilot.ts; both call its exported `decidePilot`.
 * The key is read server-side (this Node process) and never reaches the client bundle.
 */
function pilotDevApi(apiKey: string): Plugin {
  // Same guards as production (see api/pilot.ts). Without them, any web page
  // open in the developer's browser could POST to localhost and spend the key.
  const limiter = createRateLimiter(RATE_LIMIT)
  const MAX_BODY_BYTES = 8 * 1024

  return {
    name: 'pilot-dev-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/pilot', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405
          res.end('Method not allowed')
          return
        }
        const fetchSite = req.headers['sec-fetch-site']
        if (
          !isSameOrigin(
            req.headers.origin,
            req.headers.host,
            Array.isArray(fetchSite) ? fetchSite[0] : fetchSite,
            server.config.server.https ? 'https' : 'http'
          )
        ) {
          res.statusCode = 403
          res.end('Forbidden')
          return
        }
        if (!limiter.take(clientKey(req.socket.remoteAddress), Date.now()).ok) {
          res.statusCode = 429
          res.end('Too many requests')
          return
        }
        if (!apiKey) {
          res.statusCode = 500
          res.setHeader('content-type', 'application/json')
          res.end(
            JSON.stringify({ error: 'TYPESAFE_API_KEY missing in .env.local' })
          )
          return
        }

        let body = ''
        let tooLarge = false
        req.on('data', (chunk) => {
          // A grid snapshot is a few hundred bytes; stop reading anything huge
          if (tooLarge) return
          body += chunk
          if (body.length > MAX_BODY_BYTES) {
            tooLarge = true
            body = ''
          }
        })
        req.on('end', async () => {
          if (tooLarge) {
            res.statusCode = 413
            res.end('Payload too large')
            return
          }
          try {
            // Validate first, then claim the paid call: junk costs nothing,
            // and the budget is checked at the moment of spending
            const state = sanitizeState(JSON.parse(body || '{}')?.state)
            if (!state) {
              res.statusCode = 400
              res.end('Missing or invalid "state" in request body')
              return
            }
            if (!limiter.spend()) {
              res.statusCode = 429
              res.end('Too many requests')
              return
            }
            const decision = await decidePilot(state, apiKey)
            res.setHeader('content-type', 'application/json')
            res.end(JSON.stringify(decision))
          } catch (err) {
            console.error('[pilot dev] error', err)
            res.statusCode = 502
            res.setHeader('content-type', 'application/json')
            res.end(JSON.stringify({ error: 'AI pilot upstream error' }))
          }
        })
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Load all env vars (incl. non-VITE_ ones) so the dev middleware can read the
  // server-side key from .env.local.
  const env = loadEnv(mode, process.cwd(), '')

  return {
    plugins: [react(), pilotDevApi(env.TYPESAFE_API_KEY ?? '')],
    build: {
      rolldownOptions: {
        treeshake: {
          // @react-three/postprocessing imports n8ao (ambient occlusion) from its
          // single-file entry, and n8ao ships no `sideEffects` flag, so it was
          // bundled (~20 KB gzip) although only Bloom is used. Its module scope
          // only declares constants, so it is safe to drop when nothing imports
          // from it; using <N8AO> later still works (used exports are kept).
          moduleSideEffects: [
            { test: /node_modules[\\/]n8ao[\\/]/, sideEffects: false },
          ],
        },
        output: {
          // Split stable vendor code into its own chunks so game-code changes
          // don't invalidate the (large, rarely-changing) three.js download.
          // Groups match by file path, so every file of a package lands in its
          // chunk (incl. react-dom/client, which an entry-name list misses).
          // Higher priority claims a module first; the trailing separator keeps
          // `react` from matching react-reconciler and `three` from three-stdlib.
          codeSplitting: {
            groups: [
              {
                name: 'react',
                test: /node_modules[\\/](?:react|react-dom|scheduler)[\\/]/,
                priority: 3,
              },
              { name: 'three', test: /node_modules[\\/]three[\\/]/, priority: 2 },
              {
                name: 'r3f',
                test: /node_modules[\\/](?:@react-three[\\/](?:fiber|drei|postprocessing)|postprocessing)[\\/]/,
                priority: 1,
              },
            ],
          },
        },
      },
      // three.js alone is ~700 KB minified; that's expected, not a regression
      chunkSizeWarningLimit: 900,
    },
  }
})
