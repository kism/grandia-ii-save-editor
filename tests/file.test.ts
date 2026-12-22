import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { openFile } from '../src/file'
import {
  ABILITY_BLOCKS,
  BOOK_RECORD,
  BOOKS,
  CHARACTERS,
  crcMatches,
  equipOptions,
  expAgrees,
  FIELDS,
  type Field,
  load,
  read,
  readName,
  replaceData,
  roomExists,
  roomName,
  STARTING,
  savePoint,
  storyPoint,
  storyProgress,
  updateCrc,
  writeName,
} from '../src/save'
import { importDci, list } from '../src/vmu'
import { dci, emptyVmu, vms } from './fixture'

const card = (...files: [Uint8Array, string][]) => {
  const img = emptyVmu()
  for (const [file, name] of files) importDci(img, dci(file, name))
  return img
}

describe('openFile', () => {
  it('opens a .VMS as is', () => {
    const file = vms()
    const opened = openFile(file)
    expect(opened.vms).toEqual(file)
    expect(opened.pack(opened.vms)).toEqual(file)
  })

  it('opens a .dci and packs it back with the same directory entry', () => {
    const file = dci(vms())
    const opened = openFile(file)
    expect(opened.vms).toEqual(vms())
    expect(opened.pack(opened.vms)).toEqual(file)
    expect(() => openFile(dci(vms(), 'SOULCALIBUR'))).toThrow('This .dci holds SOULCALIBUR, not a Grandia II save')
    expect(() => openFile(dci(vms()).slice(0, 32 + 512))).toThrow(/cut short/)
  })

  it('opens the Grandia save inside a VMU image and packs the edit back into a copy of the card', () => {
    const other = vms((v) => new Uint8Array(v.buffer).fill(9, 0x100, 0x200))
    const img = card([other, 'OTHERGAME'], [vms(), 'GRANDIA2_000'])
    const opened = openFile(img)
    expect(opened.source).toBe('GRANDIA2_000 from the VMU image')
    expect(opened.vms).toEqual(vms())
    const edited = opened.vms.slice()
    writeName(new DataView(edited.buffer), 'NEW VALMAR')
    const packed = openFile(opened.pack(edited))
    expect(readName(load(packed.vms))).toBe('NEW VALMAR')
    expect(img).toEqual(card([other, 'OTHERGAME'], [vms(), 'GRANDIA2_000'])) // original untouched
    expect(list(opened.pack(edited))).toEqual(list(img)) // directory and FAT unchanged
  })

  it('says which save it took from a card with several, and what a card without one holds', () => {
    expect(openFile(card([vms(), 'GRANDIA2_000'], [vms(), 'GRANDIA2_001'])).source).toBe(
      'GRANDIA2_000 from the VMU image, the first of 2 Grandia II saves on it',
    )
    expect(() => openFile(card([vms(), 'SONIC_ADV']))).toThrow(
      'This VMU image has no Grandia II save on it (it has SONIC_ADV)',
    )
    expect(() => openFile(emptyVmu())).toThrow(/no Grandia II save on it$/)
  })

  it('opens the save picked on a card, and lists every Grandia II save on it', () => {
    const second = vms((v) => v.setUint32(0x2c0, 77, true))
    const img = card([vms(), 'GRANDIA2_000'], [vms(), 'SONIC_ADV'], [second, 'GRANDIA2_001'])
    const opened = openFile(img, 'GRANDIA2_001')
    expect(opened.vms).toEqual(second)
    expect(opened.source).toBe('GRANDIA2_001 from the VMU image')
    expect(opened.card).toEqual({
      raw: img,
      saves: ['GRANDIA2_000', 'GRANDIA2_001'],
      empty: [
        'GRANDIA2_002',
        'GRANDIA2_003',
        'GRANDIA2_004',
        'GRANDIA2_005',
        'GRANDIA2_006',
        'GRANDIA2_007',
        'GRANDIA2_008',
        'GRANDIA2_009',
      ],
      name: 'GRANDIA2_001',
    })
    expect(openFile(img).card?.name).toBe('GRANDIA2_000')
    expect(() => openFile(img, 'SONIC_ADV')).toThrow('No save called SONIC_ADV on this VMU')
    expect(openFile(vms()).card).toBeUndefined()
  })

  it('replaces a Dreamcast save with a PC one: its header and icon stay, the data and description follow the PC save', () => {
    const dc = vms((v) => new Uint8Array(v.buffer).fill(5, 0x80, 0x280)) // an icon
    const pc = vms((v) => {
      v.setUint16(0x40, 0, true) // no icon: a PC save (isPc)
      new Uint8Array(v.buffer).fill(0xee, 0x90, 0x280) // its leftover memory
      v.setUint32(0x2c0, 4321, true)
      writeName(v, 'GARMIA TOWER 3RD FLOOR')
    })
    const out = replaceData(dc, pc)
    const view = load(out)
    expect(out.subarray(0, 0x10)).toEqual(dc.subarray(0, 0x10))
    expect(out.subarray(0x40, 0x46)).toEqual(dc.subarray(0x40, 0x46)) // one icon, as the Dreamcast save had
    expect(out.subarray(0x48, 0x280)).toEqual(dc.subarray(0x48, 0x280)) // its data size and icon
    expect(out.subarray(0x280)).toEqual(pc.subarray(0x280))
    expect(view.getUint32(0x2c0, true)).toBe(4321)
    expect(String.fromCharCode(...out.subarray(0x10, 0x30))).toBe('GRANDIA2 GARMIA TOWER 3RD FLOOR '.slice(0, 32))
    expect(crcMatches(view)).toBe(true)
    expect(dc).toEqual(vms((v) => new Uint8Array(v.buffer).fill(5, 0x80, 0x280))) // target untouched
    expect(() => replaceData(dc, pc.slice(0, 0x1000))).toThrow(/damaged/)
    expect(() => replaceData(dc, new Uint8Array(4608))).toThrow(/Not a Dreamcast save/)
  })

  it('offers no empty slot on a card without 9 free blocks', () => {
    const img = card([vms(), 'GRANDIA2_000'])
    // Mark all but 8 free blocks used
    const fat = 254 * 512
    let free = 0
    for (let b = 0; b < 200; b++)
      if ((img[fat + b * 2] | (img[fat + b * 2 + 1] << 8)) === 0xfffc && free++ >= 8) img.set([0xfa, 0xff], fat + b * 2)
    expect(openFile(img).card?.empty).toEqual([])
  })

  it('points from a .VMI to its .VMS', () => {
    expect(() => openFile(new Uint8Array(108))).toThrow(/\.VMI file.*Drop the \.VMS/)
  })
})

// The downloaded saves in saves/ (gitignored, so this only runs where they are): every .VMS, .dci and VMU image must
// load with a matching CRC, and packing it back unedited must give the exact same bytes
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]))
// Saves edited outside the game (in an edited/ folder) break its rules, so they're left out
const real = existsSync('saves')
  ? files('saves').filter((f) => /\.(vms|dci|bin)$/i.test(f) && !/\bedited\//.test(f))
  : []

describe.skipIf(!real.length)('real saves in saves/', () => {
  it.each(real)('%s loads with a matching CRC and packs back byte for byte', (path) => {
    const raw = new Uint8Array(readFileSync(path))
    const opened = openFile(raw)
    const view = load(opened.vms)
    expect(crcMatches(view)).toBe(true)
    expect(readName(view)).toMatch(/^[\x20-\x7e]+$/)
    // A room the disc has a map for
    expect(roomExists(view.getUint8(0xeb9), view.getUint8(0xeb8))).toBe(true)
    // and the save point name the game wrote is the name scraped for that room
    expect(readName(view)).toBe(roomName(view.getUint8(0xeb9), view.getUint8(0xeb8)))
    // and where its room has a save point, the player stood within reach of it
    const point = savePoint(view.getUint8(0xeb9), view.getUint8(0xeb8))
    if (point) expect(Math.hypot(...point.map((v, i) => v - view.getFloat32(0x2e0 + 4 * i, true)))).toBeLessThan(100)
    // It sits on a story point the map scripts set
    expect(storyPoint(storyProgress(view))?.exact).toBe(true)
    // Every character's level, exp and remaining exp agree with the disc's exp table
    for (const c of CHARACTERS) {
      const get = (name: string) => read(view, FIELDS.find((f) => f.group === c && f.name === name) as Field)
      expect(expAgrees(get('Level'), get('EXP'), get('Remaining EXP')), c).toBe(true)
      // and everything equipped is empty or something the game lets that character equip in that slot
      for (const f of FIELDS.filter((f) => f.group === c && f.slot)) {
        const record = read(view, f)
        if (record) expect(equipOptions(CHARACTERS.indexOf(c), f.slot ?? 0, true), `${c} ${f.name}`).toContain(record)
      }
      // and every equipped skill is a learned one (level 1+) in a skill book
      for (let j = 1; j <= 6; j++) {
        const book = get(`Skill ${j} Book`)
        if (!book) continue
        const name = BOOKS[book - BOOK_RECORD]
        expect(name, `${c} skill ${j}`).toBeDefined()
        const skill = `${name} ${get(`Skill ${j}`) + 1}`
        const at = (n: string) => read(view, FIELDS.find((f) => f.group === 'Skill Books' && f.name === n) as Field)
        expect(at(`${skill} Level`), `${c} skill ${j}: ${skill}`).toBeGreaterThan(0)
      }
    }
    // Every move, Mana Egg and skill book slot is as a new game has it, apart from the levels (and so what
    // abilityOptions offers with game limits)
    for (const [kind, [at, size]] of Object.entries(ABILITY_BLOCKS))
      STARTING[kind as keyof typeof STARTING].forEach((block, i) => {
        const held = [...opened.vms.subarray(at + size * i, at + size * (i + 1))]
        const unlevelled = (b: number[]) => b.map((x, j) => (j % 4 === 1 ? 0 : x))
        expect(unlevelled(held), `${kind} ${i}`).toEqual(unlevelled(block))
      })
    // What the download does with no edits: rewrite the name and CRC, then pack
    const bytes = opened.vms.slice()
    const copy = new DataView(bytes.buffer)
    writeName(copy, readName(view))
    updateCrc(copy)
    expect(opened.pack(bytes)).toEqual(raw)
  })
})
