import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { FIELDS } from '../src/save'
import { LANGUAGES, t } from '../src/strings'

test('t falls back to the English and fills placeholders, leaving unknown ones as written', () => {
  expect(t('Reset all')).toBe('Reset all')
  expect(t('Loaded {file}', { file: 'G.VMS' })).toBe('Loaded G.VMS')
  expect(t('{a} of {b}', { a: 1, b: 2 })).toBe('1 of 2')
  expect(t('Changes ({n})')).toBe('Changes ({n})')
  expect(t('Holy Egg 3 Level')).toBe('Holy Egg 3 Level')
})

// Every key the editor's own text uses, as far as reading the source finds them: t() on a string literal, index.html's
// data-t contents and translated attributes, and FIELDS' names and windows. Keys the page builds (character, egg and
// book names) are FIELDS groups or game names; e2e/editor.spec.ts checks a translated page for any left in English
const unquote = (s: string) => s.slice(1, -1).replace(/\\(.)/g, '$1')
function keys(): Set<string> {
  const found = new Set<string>()
  for (const file of readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f))) {
    const source = readFileSync(`src/${file}`, 'utf8')
    for (const m of source.matchAll(/\bt\(\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")/g)) found.add(unquote(m[1]))
  }
  const html = readFileSync('index.html', 'utf8')
  // maps.html's as well, for the View location window
  for (const m of (html + readFileSync('maps.html', 'utf8')).matchAll(
    /<(\w+)[^>]*\bdata-t\b[^>]*>([\s\S]*?)<\/\1\s*>/g,
  ))
    found.add(m[2].trim().replace(/\s+/g, ' '))
  for (const m of html.matchAll(/\b(?:title|placeholder|aria-label)="([^"]+)"/g)) found.add(m[1])
  found.add(/<title>(.*)<\/title>/.exec(html)?.[1] ?? '')
  for (const name of FIELDS.flatMap((f) => [f.name, f.group])) {
    const numbered = /^(.+?) \d+( \w+)?$/.exec(name) // strings.ts NUMBERED
    if (numbered) found.add(numbered[1]).add(`{name} {n}${numbered[2] ?? ''}`)
    else found.add(name)
  }
  return found
}

const placeholders = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort()
// The characters the game font draws (public/ui, scripts/extract-assets.py): bitmapText.ts silently skips the rest
const glyphs = (atlas: string) =>
  Object.keys(JSON.parse(readFileSync(`public/ui/${atlas}.json`, 'utf8')).glyphs).map(Number)
const LATIN = new Set(glyphs('Grandia24'))
const JAPANESE = new Set([...LATIN, ...glyphs('Grandia24-ja')])

for (const lang of Object.keys(LANGUAGES).filter((l) => l !== 'en'))
  test(`${lang} translates every key, with the same placeholders`, async () => {
    const [game, ui] = await Promise.all([import(`../src/i18n/${lang}.json`), import(`../src/i18n/ui-${lang}.ts`)])
    const table: Record<string, string> = { ...game.default, ...ui.default }
    expect([...keys()].filter((k) => !(k in table))).toEqual([])
    for (const [en, tr] of Object.entries(table)) expect(placeholders(tr), en).toEqual(placeholders(en))
    // Not markup, nor the soft hyphens in a few German descriptions, which never show
    const font = lang === 'ja' ? JAPANESE : LATIN
    const text = Object.values(table)
      .join('')
      .replace(/<[^>]*>|\u00ad/g, '')
    expect([...new Set([...text].filter((c) => !font.has(c.charCodeAt(0))))]).toEqual([])
  })
