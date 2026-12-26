// `virtual:bundled-saves`: the playthrough saves in save-history/ shipped with the site, newest first, for the Saves
// window (ui/saves.tsx). Each file becomes a hashed asset through Vite's ?url, and what the window shows about it is read
// here, at build time, as plain numbers so the page can word them in its own language
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Plugin } from 'vite'
import { openSave } from '../src/file.ts'
import { field, partyOf, read, readName, storyProgress } from '../src/save.ts'
import { vmsFiles } from './saves-dir.ts'

const ID = 'virtual:bundled-saves'

export const saveInfo = (bytes: Uint8Array) => {
  const view = openSave(bytes)
  return {
    point: readName(view),
    frames: read(view, field('Metadata', 'Play Time')),
    story: storyProgress(view),
    level: read(view, field('Ryudo', 'Level')),
    gold: read(view, field('Currency', 'Gold')),
    special: read(view, field('Currency', 'Special Coins')),
    magic: read(view, field('Currency', 'Magic Coins')),
    area: read(view, field('Location', 'Area')),
    room: read(view, field('Location', 'Room')),
    party: partyOf(view),
  }
}

// ponytail: a save added while `pnpm dev` runs shows after a restart; watch the folder if that gets annoying
export const bundledSaves = (dir: string): Plugin => ({
  name: 'bundled-saves',
  resolveId: (id) => (id === ID ? `\0${ID}` : undefined),
  load(id) {
    if (id !== `\0${ID}`) return
    // A save that won't load fails the build: it's our own folder
    const names = vmsFiles(dir).reverse()
    const imports = names.map((name, i) => `import u${i} from ${JSON.stringify(`${resolve(dir, name)}?url`)}`)
    const rows = names.map(
      (name, i) =>
        `{ name: ${JSON.stringify(name)}, url: u${i}, ...${JSON.stringify(saveInfo(readFileSync(join(dir, name))))} }`,
    )
    return `${imports.join('\n')}\nexport default [${rows.join(',\n')}]\n`
  },
})
