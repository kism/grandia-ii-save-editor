/// <reference types="vitest/config" />
import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vite'
import { savesDir } from './scripts/saves-dir.ts'

export default defineConfig({
  // Vitest runs tests in Node; the plugin would start a second dev server and refuse
  // SAVES=<dir> lists that folder's saves in the dev editor and saves edits back into it (scripts/saves-dir.ts)
  plugins: process.env.VITEST ? [] : [cloudflare(), ...(process.env.SAVES ? [savesDir(process.env.SAVES)] : [])],
  // e2e/ is Playwright's
  test: { include: ['tests/**/*.test.ts'] },
})
