// What changed between saves, with every byte no FIELDS row explains listed as unknown: how to find the flags in TODO.md
// (boss flags, chests). node scripts/diff-saves.ts <a> <b>, or <dir> for each consecutive pair (save-history/ names
// sort in order)
import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { openSave } from '../src/file.ts'
import flags from '../src/flags.json' with { type: 'json' }
import {
  FIELDS,
  type Field,
  field,
  NAME_LENGTH,
  NAME_OFFSET,
  read,
  readName,
  roomName,
  storyPoint,
  storyProgress,
} from '../src/save.ts'
import { vmsFiles } from './saves-dir.ts'

// The header below 0x280 (description, CRC, icon) changes with every save
const DATA = 0x280
const SIZE = { u8: 1, u16: 2, u32: 4, f32: 4 }
const hex = (n: number) => `0x${n.toString(16).toUpperCase()}`
const bytesHex = (view: DataView, from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) =>
    view
      .getUint8(from + i)
      .toString(16)
      .padStart(2, '0'),
  ).join(' ')

// A field's value, positions to two places
const shown = (view: DataView, f: Field) => (f.type === 'f32' ? +read(view, f).toFixed(2) : read(view, f))

const owner = new Map<number, Field>()
for (const f of FIELDS) for (let i = 0; i < SIZE[f.type]; i++) owner.set(f.offset + i, f)

// Pickups (chests and items lying about) and bosses fought by walking up to them, one bit each: Cofeiini's Steam guide
// "Dissecting Grandia 2 save data for editing", sections "Collected Items" and "Bosses". The guide numbers bits 1-8 from
// the high bit
const flagsAt = Map.groupBy(flags, (f) => f.offset)
const PICKUPS = flags.filter((f) => f.kind === 'pickup')
const collected = (view: DataView) => PICKUPS.filter((f) => view.getUint8(f.offset) & f.mask).length

const open = (path: string) => openSave(readFileSync(path))
const where = (view: DataView) => {
  const area = read(view, field('Location', 'Area'))
  const room = read(view, field('Location', 'Room'))
  const story = storyProgress(view)
  return `${roomName(area, room) ?? `${hex(area)}/${hex(room)}`}, story ${hex(story)} ${storyPoint(story)?.event ?? ''}`
}

const diff = (pathA: string, pathB: string) => {
  const a = open(pathA)
  const b = open(pathB)
  console.log(`\n${basename(pathA)} -> ${basename(pathB)}\n  ${where(a)} -> ${where(b)}`)
  // Notes on what happened in play, beside a save worth a second look
  if (existsSync(`${pathB}.md`)) console.log(readFileSync(`${pathB}.md`, 'utf8').trim().replace(/^/gm, '  | '))
  console.log(`  pickups ${collected(a)} -> ${collected(b)} of ${PICKUPS.length}`)
  const end = Math.min(a.byteLength, b.byteLength)
  const seen = new Set<Field>()
  for (let at = DATA; at < end; at++) {
    if (a.getUint8(at) === b.getUint8(at)) continue
    if (at >= NAME_OFFSET && at < NAME_OFFSET + NAME_LENGTH) {
      console.log(`  ${hex(NAME_OFFSET)} save point name: ${readName(a)} -> ${readName(b)}`)
      at = NAME_OFFSET + NAME_LENGTH - 1
      continue
    }
    const f = owner.get(at)
    if (f) {
      if (!seen.has(f)) console.log(`  ${hex(f.offset)} ${f.group}: ${f.name} ${shown(a, f)} -> ${shown(b, f)}`)
      seen.add(f)
      continue
    }
    // Named flags in this byte; any other changed bits fall through as unknown
    const changed = a.getUint8(at) ^ b.getUint8(at)
    let named = 0
    for (const flag of flagsAt.get(at) ?? []) {
      if (!(changed & flag.mask)) continue
      console.log(`  ${hex(at)} ${flag.kind}: ${flag.name} ${b.getUint8(at) & flag.mask ? 'done' : 'undone'}`)
      named |= flag.mask
    }
    if (named === changed) continue
    // A run of unknown changed bytes, printed together; a single byte also says which bits flipped
    let to = at + 1
    while (to < end && !owner.has(to) && !flagsAt.has(to) && a.getUint8(to) !== b.getUint8(to)) to++
    // Bit 0 is the low bit
    const bitList = (mask: number) => [...Array(8).keys()].filter((i) => mask & (1 << i)).join(',')
    const set = b.getUint8(at) & ~a.getUint8(at) & ~named
    const cleared = a.getUint8(at) & ~b.getUint8(at) & ~named
    const flipped =
      to - at === 1
        ? ` (${[set && `bit ${bitList(set)} set`, cleared && `bit ${bitList(cleared)} cleared`].filter(Boolean).join(', ')})`
        : ''
    console.log(
      `  ${hex(at)}${to - at > 1 ? `-${hex(to - 1)}` : ''} unknown: ${bytesHex(a, at, to)} -> ${bytesHex(b, at, to)}${flipped}`,
    )
    at = to - 1
  }
}

const args = process.argv.slice(2)
if (args.length === 1 && statSync(args[0]).isDirectory()) {
  const files = vmsFiles(args[0]).map((f) => resolve(args[0], f))
  for (let i = 1; i < files.length; i++) diff(files[i - 1], files[i])
} else if (args.length === 2) diff(args[0], args[1])
else {
  console.error('Usage: node scripts/diff-saves.ts <a> <b> | <dir>')
  process.exit(1)
}
