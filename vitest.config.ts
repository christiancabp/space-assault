import { defineConfig } from 'vitest/config'

// Kept apart from vite.config.ts on purpose: unit tests cover pure logic and must
// not load the app config (React plugin, env loading, the /api/pilot dev middleware).
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
