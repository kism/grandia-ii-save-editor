import { existsSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { fillPage, readSaves } from '../scripts/saves-page'

const template = readFileSync('saves.html', 'utf8')
const saves = readSaves('save-history')

it('lists every bundled save on /saves, with who was in the party', () => {
  const html = fillPage(template, saves, (name) => `/files/${name}`)
  expect(html).not.toMatch(/%SAVES_|<!--saves/)
  for (const { name } of saves) {
    expect(existsSync(`save-history/${name}`)).toBe(true)
    expect(html).toContain(`href="/files/${name}" download="${name}"`)
    expect(html).toContain(`href="/?save=${name}"`)
  }
  // Millenia had taken Elena's place in Aira's Space
  const row = html.split('<li ').find((li) => li.includes("Before Valmar's Eye"))
  expect(row).toContain('Party: Ryudo, Millenia, Roan, Mareg')
})

it('fails the build when an important save is gone', () => {
  expect(() => fillPage(template, saves.slice(1), (name) => name)).toThrow('No save 1 ')
})
