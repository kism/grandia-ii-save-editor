/** @jsxImportSource preact */
// (above: vite.config.ts's own bundler, which loads this file, doesn't read tsconfig.json's)
// /saves: the bundled saves as a plain HTML page for search engines and links, where the editor's Saves window needs
// script. saves.html is the page, written by hand; this fills in the lists from save-history/ as it's built, each save's
// row as that window has it (src/saves-list.tsx)
import { readFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { renderToStaticMarkup } from 'preact-render-to-string'
import type { Plugin } from 'vite'
import { AREAS, roomName } from '../src/save.ts'
import { SaveCells } from '../src/saves-list.tsx'
import { saveInfo } from './bundled-saves.ts'
import { vmsFiles } from './saves-dir.ts'

// Saves worth finding by name, by their number in save-history/ (the file name's; its date may change). What each is
// just before comes from the save after it and its note
const IMPORTANT: Record<number, string> = {
  1: 'Start of the game',
  9: 'Before the first fight with Millenia',
  10: 'Elena joins the party',
  15: 'Millenia joins the party',
  19: 'Roan joins the party',
  20: 'Before the Durham Minotaur',
  27: 'Before the Beast Man',
  33: 'Mareg joins the party',
  35: "Before Valmar's Tongue",
  54: 'Before the Eyeball Bats',
  62: "Before Valmar's Eye",
  72: 'Arriving at St. Heim Papal State',
  84: 'Leaving St. Heim for Cyrum Kingdom',
  106: "Before Valmar's Claw",
  107: 'Before Melfice in Cyrum Castle',
  110: 'Tio joins the party',
  116: 'Before the Crimson Tails',
  126: 'Before Melfice on Grail Mountain',
  141: 'Before the Leck Guarder',
  144: 'Before the Naga Queens',
  146: 'Before the Tio Clone',
  157: "Before Valmar's Body",
  161: 'Before the Granas Knights',
  162: "Before Valmar's Heart",
  167: "Arriving on Valmar's Moon",
  170: 'Before the Egg Guardian',
  171: 'Cyrum Kingdom under attack',
  174: 'King Roan joins the party',
  176: 'Leaving Cyrum Kingdom for the Raul Hills',
  187: 'Raul Hills cleared of items',
  190: 'Before the Birthplace of the Gods',
  193: 'Before the Dual Fists',
  194: 'Before the Guardians',
  202: 'Before New Valmar',
  203: 'Before Valmar Magna',
  208: 'Before the two Valmar Magnas',
  209: 'Before the Valmar Core',
  210: 'Millenia returns to the party',
  212: "Before Valmar's Tongue in New Valmar",
  213: "Before Valmar's Eye in New Valmar",
  214: "Before Valmar's Heart in New Valmar",
  215: 'Before Zera Valmar',
}

type Save = ReturnType<typeof saveInfo> & { name: string }
export const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c)
const numberOf = (name: string) => Number(/_(\d{6})_/.exec(name)?.[1])
const place = (s: Save) => roomName(s.area, s.room) ?? s.point

export const readSaves = (dir: string): Save[] =>
  vmsFiles(dir).map((name) => ({ name, ...saveInfo(readFileSync(join(dir, name))) }))

// url: where a save's file is served
export const fillPage = (html: string, saves: Save[], url: (name: string) => string) => {
  const row = (s: Save, i: number) => {
    const title = IMPORTANT[numberOf(s.name)]
    const kinds = [i === 0 && 'first', title && 'important'].filter(Boolean).join(' ')
    const label = `${title || place(s)}, save ${numberOf(s.name)}`
    return (
      <li class={`saves-row ${kinds}`}>
        <SaveCells save={s} title={title}>
          <span class="money-text">Party: {s.party.join(', ')}</span>
          <span class="save-links">
            <a href={url(s.name)} download={s.name} aria-label={`Download ${label}`}>
              Download
            </a>
            <a href={`/?save=${encodeURIComponent(s.name)}`} rel="nofollow" aria-label={`Open in editor: ${label}`}>
              Open in editor
            </a>
          </span>
        </SaveCells>
      </li>
    )
  }
  for (const [n, title] of Object.entries(IMPORTANT))
    if (!saves.some((s) => numberOf(s.name) === Number(n)))
      throw new Error(`No save ${n} in save-history for "${title}" (scripts/saves-page.tsx)`)
  // In the order the story first reaches each area
  const areas = [...Map.groupBy(saves, (s) => AREAS[s.area] ?? 'Elsewhere')].map(([area, list]) => (
    <section class="window">
      <div class="saves-row saves-head">
        <h3>{area}</h3>
        <span>Play Time</span>
        <span>Level</span>
      </div>
      <ul>{list.map(row)}</ul>
    </section>
  ))
  const fill: Record<string, string> = {
    '%SAVES_COUNT%': String(saves.length),
    '%SAVES_FIRST%': esc(AREAS[saves[0].area] ?? ''),
    '%SAVES_LAST%': esc(AREAS[saves[saves.length - 1].area] ?? ''),
    '%SAVES_AREAS%': String(areas.length),
    '%SAVES_IMPORTANT%': String(Object.keys(IMPORTANT).length),
    '<!--saves:areas-->': areas.map((area) => renderToStaticMarkup(area)).join('\n'),
  }
  return Object.entries(fill).reduce((page, [mark, text]) => page.replaceAll(mark, () => text), html)
}

export const savesPage = (dir: string): Plugin => ({
  name: 'saves-page',
  transformIndexHtml: {
    order: 'post',
    handler(html, { filename, bundle }) {
      if (basename(filename) !== 'saves.html') return
      // Built, each save is the hashed asset the Saves window uses (bundled-saves.ts); in dev, the file itself
      const built = new Map(
        Object.values(bundle ?? {}).flatMap((f) =>
          f.type === 'asset' ? f.originalFileNames.map((from) => [resolve(from), `/${f.fileName}`] as const) : [],
        ),
      )
      return fillPage(html, readSaves(dir), (name) => {
        if (!bundle) return `/${dir}/${name}`
        const url = built.get(resolve(dir, name))
        if (!url) throw new Error(`${name} isn't in the build`)
        return url
      })
    },
  },
})
