// /saves: the bundled saves as a plain HTML page for search engines and links, where the editor's Saves window needs
// script. saves.html is the page, written by hand; this fills in the lists from save-history/ as it's built
import { readFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import type { Plugin } from 'vite'
import { openSave } from '../src/file.ts'
import { AREAS, formatFrames, partyOf, roomName, storyPoint } from '../src/save.ts'
import { saveInfo } from './bundled-saves.ts'
import { vmsFiles } from './saves-dir.ts'

// Saves worth finding by name, by their number in save-history/ (the file name's; its date may change). What each is
// just before comes from the save after it and its note
const IMPORTANT: Record<number, string> = {
  1: 'Start of the game',
  10: 'Elena joins the party',
  15: 'Millenia joins the party',
  20: 'Before the Durham Minotaur',
  27: 'Before the Beast Man',
  33: 'Mareg joins the party',
  35: "Before Valmar's Tongue",
  54: 'Before the Eyeball Bats',
  62: "Before Valmar's Eye",
  72: 'Arriving at St. Heim Papal State',
  84: 'Leaving St. Heim for Cyrum Kingdom',
}

type Save = ReturnType<typeof saveInfo> & { name: string; party: string[] }
const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c)
const numberOf = (name: string) => Number(/_(\d{6})_/.exec(name)?.[1])
const place = (s: Save) => roomName(s.area, s.room) ?? s.point

export const readSaves = (dir: string): Save[] =>
  vmsFiles(dir).map((name) => {
    const bytes = readFileSync(join(dir, name))
    return { name, ...saveInfo(bytes), party: partyOf(openSave(bytes)) }
  })

// url: where a save's file is served
export const fillPage = (html: string, saves: Save[], url: (name: string) => string) => {
  const row = (s: Save, i: number) => {
    const title = IMPORTANT[numberOf(s.name)] ?? ''
    const kinds = [i === 0 && 'first', title && 'important'].filter(Boolean).join(' ')
    const point = storyPoint(s.story)
    const event = point?.event && `${point.exact ? '' : 'After: '}${point.event}`
    const about = [
      `Ryudo level ${s.level}`,
      `${formatFrames(s.frames)} played`,
      `${s.gold.toLocaleString('en')} gold`,
      `Party: ${s.party.join(', ')}`,
    ]
    const label = esc(`${title || place(s)}, save ${numberOf(s.name)}`)
    return `<li class="${kinds}">
<div>${esc([title, place(s), event].filter(Boolean).join(' · '))}</div>
<div>${esc(about.join(' · '))}</div>
<div class="save-links"><a href="${esc(url(s.name))}" download="${esc(s.name)}" aria-label="Download ${label}">Download</a>
<a href="/?save=${encodeURIComponent(s.name)}" rel="nofollow" aria-label="Open in editor: ${label}">Open in editor</a></div>
</li>`
  }
  for (const [n, title] of Object.entries(IMPORTANT))
    if (!saves.some((s) => numberOf(s.name) === Number(n)))
      throw new Error(`No save ${n} in save-history for "${title}" (scripts/saves-page.ts)`)
  // In the order the story first reaches each area
  const areas = [...Map.groupBy(saves, (s) => AREAS[s.area] ?? 'Elsewhere')].map(
    ([area, list]) => `<section class="window">
<h3>${esc(area)}</h3>
<ul>${list.map(row).join('\n')}</ul>
</section>`,
  )
  const fill: Record<string, string> = {
    '%SAVES_COUNT%': String(saves.length),
    '%SAVES_FIRST%': esc(AREAS[saves[0].area] ?? ''),
    '%SAVES_LAST%': esc(AREAS[saves[saves.length - 1].area] ?? ''),
    '%SAVES_AREAS%': String(areas.length),
    '%SAVES_IMPORTANT%': String(Object.keys(IMPORTANT).length),
    '<!--saves:areas-->': areas.join('\n'),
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
