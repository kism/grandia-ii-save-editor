/// <reference types="vitest/config" />
import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({
  // Vitest runs tests in Node; the plugin would start a second dev server and refuse
  plugins: process.env.VITEST ? [] : [cloudflare()],
  // e2e/ is Playwright's
  test: { include: ['tests/**/*.test.ts'] },
})
