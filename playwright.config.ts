import { defineConfig, devices } from '@playwright/test'

// Runs against `vite preview`, which serves the last build (.cloudflare/output/) in workerd, so `pnpm build` first
export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  use: { baseURL: 'http://localhost:4173' },
  // ponytail: chromium only, add firefox/webkit projects when a bug needs them
  projects: [{ name: 'chromium', use: devices['Desktop Chrome'] }],
  webServer: {
    command: 'pnpm preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
  },
})
