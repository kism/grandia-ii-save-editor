/// <reference types="vitest/config" />
import { execSync } from 'node:child_process'
import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vite'
import pkg from './package.json' with { type: 'json' }
import { bundledSaves } from './scripts/bundled-saves.ts'
import { mapsPage } from './scripts/maps-page.ts'
import { savesDir } from './scripts/saves-dir.ts'
import { savesPage } from './scripts/saves-page.ts'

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
      // save-history/ ships with the site, for the Saves window (scripts/bundled-saves.ts)
      bundledSaves('save-history'),
      // and as a plain page at /saves (scripts/saves-page.ts)
      savesPage('save-history'),
      // A map of every room, at /maps and a page for each area (scripts/maps-page.ts)
      mapsPage(),
    ],
    environments: {
      client: { build: { rolldownOptions: { input: ['index.html', 'saves.html', 'maps.html', 'maps-area.html'] } } },
    },
    // e2e/ is Playwright's
    test: { include: ['tests/**/*.test.ts'] },
  }
})
