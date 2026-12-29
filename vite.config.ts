/// <reference types="vitest/config" />
import { execSync } from 'node:child_process'
import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vite'
import pkg from './package.json' with { type: 'json' }
import { bundledSaves } from './scripts/bundled-saves.ts'
import { liveGame } from './scripts/live-game.ts'
import { savesDir } from './scripts/saves-dir.ts'
import { savesPage } from './scripts/saves-page.tsx'
import { viewerPage } from './scripts/viewer-page.ts'

// The HTML comment at the top of a built page (index.html): `<repo> @ v<version> (<sha>)`. Here, not in a build script,
// so every build has it, cf's own included (`cf previews deploy` runs vite build itself). `pnpm dev` keeps
// .env.development's. Credentials CI may have put in the remote URL are stripped
const git = (args: string) => {
  try {
    return execSync(`git ${args}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return ''
  }
}

export default defineConfig(({ command }) => {
  if (command === 'build')
    process.env.VITE_SOURCE ??= `${git('remote get-url origin').replace(/\/\/[^@/]*@/, '//')} @ v${pkg.version} (${git('rev-parse HEAD')})`
  return {
    // Vitest runs tests in Node; the plugin would start a second dev server and refuse
    // SAVES=<dir> lists that folder's saves in the dev editor and saves edits back into it (scripts/saves-dir.ts)
    // Vite skips false entries; a plain list so `cf migrate` and the like can find the plugins
    plugins: [
      !process.env.VITEST && cloudflare(),
      !process.env.VITEST && !!process.env.SAVES && savesDir(process.env.SAVES),
      // /maps follows the PC version running here (scripts/live-game.ts); dev server only
      !process.env.VITEST && liveGame(),
      // save-history/ ships with the site, for the Saves window (scripts/bundled-saves.ts)
      bundledSaves('save-history'),
      // and as a plain page at /saves (scripts/saves-page.tsx)
      savesPage('save-history'),
      // Every room to fly through, at /maps (scripts/viewer-page.ts)
      viewerPage(),
    ],
    environments: {
      client: {
        build: { rolldownOptions: { input: ['index.html', 'saves.html', 'maps.html', 'patch.html'] } },
      },
    },
    // e2e/ is Playwright's
    test: { include: ['tests/**/*.test.ts'] },
  }
})
