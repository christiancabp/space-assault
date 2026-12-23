import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { decidePilot } from './api/pilot.ts'

/**
 * Dev-only: serve POST /api/pilot from the Vite dev server so the AI pilot works
 * under `npm run dev` without needing `vercel dev`. Production uses the real
 * serverless function at api/pilot.ts; both call its exported `decidePilot`.
 * The key is read server-side (this Node process) and never reaches the client bundle.
 */
function pilotDevApi(apiKey: string): Plugin {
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
        if (!apiKey) {
          res.statusCode = 500
          res.setHeader('content-type', 'application/json')
          res.end(
            JSON.stringify({ error: 'TYPESAFE_API_KEY missing in .env.local' })
          )
          return
        }

        let body = ''
        req.on('data', (chunk) => {
          body += chunk
        })
        req.on('end', async () => {
          try {
            const { state } = JSON.parse(body || '{}')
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
