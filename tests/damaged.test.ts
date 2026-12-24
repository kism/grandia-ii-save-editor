// Damaged and odd files: each must open, or be refused with a message meant for the user, and never lose bytes that
// weren't edited. The damage is random but seeded, so a failure repeats; its message says which file it was
import { describe, expect, it } from 'vitest'
import { gaps, reminders } from '../scripts/reminders'
import { openFile } from '../src/file'
import {
  CHARACTERS,
  crcMatches,
  FIELDS,
  field,
  formatFrames,
  fullStat,
  icon,
  load,
  metCharacters,
  partyOf,
  read,
  readName,
  roomName,
  storyPoint,
  storyProgress,
  write,
} from '../src/save'
import { unusual } from '../src/unusual'
import { addFile, extract, list } from '../src/vmu'
import { dci, emptyVmu, vms } from './fixture'

const EACH = 100 // files per kind of file and damage

const random = (seed: number) => (n: number) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return Math.floor((seed / 2 ** 32) * n)
}
type Random = ReturnType<typeof random>

const card = emptyVmu()
addFile(card, 'GRANDIA2_000', vms())
addFile(card, 'SONIC_ADV', vms())
addFile(card, 'GRANDIA2_003', vms())
const FILES: Record<string, Uint8Array<ArrayBuffer>> = {
  'Dreamcast save': vms(),
  'PC save': vms((v) => v.setUint16(0x40, 0, true)),
  '.dci': dci(vms()),
  'VMU image': card,
}

const scatter = (b: Uint8Array<ArrayBuffer>, r: Random, from: number, to: number, most: number) => {
  const out = b.slice()
  for (let i = 1 + r(most); i--; ) out[from + r(to - from)] = r(256)
  return out
}
const run = (b: Uint8Array<ArrayBuffer>, r: Random, value: number) => {
  const at = r(b.length)
  return b.slice().fill(value, at, at + r(600))
}
const DAMAGE: Record<string, (b: Uint8Array<ArrayBuffer>, r: Random) => Uint8Array<ArrayBuffer>> = {
  'stray bytes': (b, r) => scatter(b, r, 0, b.length, 40),
  'header bytes': (b, r) => scatter(b, r, 0, 0x80, 8),
  'last blocks (a card keeps its directory there)': (b, r) => scatter(b, r, b.length - 3 * 512, b.length, 8),
  'random game data': (b, r) => b.slice().map((x, i) => (i >= 0x290 && i < 0x1104 ? r(256) : x)),
  'a run of FF': (b, r) => run(b, r, 0xff),
  'a run of zeros': (b, r) => run(b, r, 0),
  'cut short': (b, r) => b.slice(0, r(b.length)),
  'too long': (b, r) => new Uint8Array([...b, ...new Uint8Array(1 + r(1024))]),
}

// Opened, or undefined when refused; anything but a plain Error (a TypeError, a RangeError) is a crash, not a message
const open = (raw: Uint8Array<ArrayBuffer>) => {
  const before = raw.slice()
  try {
    const opened = openFile(raw)
    return { ...opened, view: load(opened.vms) }
  } catch (e) {
    if (!(e instanceof Error) || e.constructor !== Error || !e.message) throw e
  } finally {
    if (!Buffer.from(raw).equals(before)) expect.fail('opening changed the file')
  }
}

// Everything the page and scripts work out from a save, then an unedited download
const use = (raw: Uint8Array<ArrayBuffer>) => {
  const opened = open(raw)
  if (!opened) return false
  const { view } = opened
  const get = (group: string, name: string) => read(view, field(group, name))
  readName(view)
  icon(view)
  crcMatches(view)
  partyOf(view)
  metCharacters(storyProgress(view))
  storyPoint(storyProgress(view))
  roomName(get('Location', 'Area'), get('Location', 'Room'))
  formatFrames(get('Metadata', 'Play Time'))
  unusual(view)
  reminders(view)
  gaps(view)
  for (const who of CHARACTERS) for (const stat of ['HP', 'MP', 'SP'] as const) fullStat(get, who, stat)
  const bytes = opened.vms.slice()
  const copy = load(bytes)
  for (const f of FIELDS) {
    const value = read(view, f)
    if (Number.isFinite(value) && value >= (f.min ?? 0) && value <= f.max) write(copy, f, value, false)
  }
  if (!Buffer.from(opened.pack(bytes)).equals(raw)) expect.fail('an unedited download differs')
  return true
}

const each = (seed: number, test: (r: Random) => void) => {
  for (let i = 0; i < EACH; i++)
    try {
      test(random(seed * EACH + i))
    } catch (e) {
      throw new Error(`file ${i}: ${e instanceof Error ? e.message : e}`, { cause: e })
    }
}

describe.each(Object.entries(FILES))('a damaged %s', (_, file) => {
  it('opens whole', () => expect(use(file)).toBe(true))
  it.each(Object.entries(DAMAGE))('with %s opens or is refused', (name, damage) => {
    each(Object.keys(DAMAGE).indexOf(name) + 1, (r) => use(damage(file, r)))
  })
})

it('refuses files of nothing, whatever their size', () => {
  for (const size of [0, 1, 31, 32, 108, 0x280, 4607, 4608, 4609, 4640, 128 * 1024 - 1, 128 * 1024, 128 * 1024 + 1])
    for (const fill of [0, 0xff]) expect(open(new Uint8Array(size).fill(fill)), `${size} of ${fill}`).toBeUndefined()
})

it("saving to a damaged card leaves its other files' contents alone", () => {
  let saved = 0
  each(99, (r) => {
    const raw = scatter(card, r, 253 * 512, 256 * 512, 12) // directory, FAT and root
    const contents = (img: Uint8Array) =>
      list(img).map(({ name }) => {
        try {
          return `${name} ${Buffer.from(extract(img, name)).toString('hex')}`
        } catch {
          return `${name} unreadable`
        }
      })
    const empty = open(raw)?.card?.empty[0]
    if (!empty) return
    const before = contents(raw)
    const img = raw.slice()
    try {
      addFile(img, empty, vms())
    } catch (e) {
      if (!(e instanceof Error) || e.constructor !== Error) throw e
      return
    }
    saved++
    const after = contents(img)
    for (const [i, was] of before.entries()) if (after[i] !== was) expect.fail(`${was.slice(0, 20)} changed`)
  })
  expect(saved).toBeGreaterThan(0)
})
