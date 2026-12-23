import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Field } from '../src/save'
import {
  AREAS,
  BOOK_RECORD,
  crc,
  crcMatches,
  expAgrees,
  FIELDS,
  formatFrames,
  fullStat,
  icon,
  isDci,
  isPc,
  LEVEL_EXP,
  levelFor,
  levelStats,
  limit,
  load,
  MIN_SIZE,
  metCharacters,
  read,
  readName,
  remainingExp,
  roomExists,
  roomName,
  roomPosition,
  savePoint,
  skillSlotsFor,
  storyPoint,
  storyProgress,
  swapWords,
  updateCrc,
  write,
  writeName,
} from '../src/save'
import { vms } from './fixture'

const blank = () => load(vms())
const field = (name: string) => {
  const f = FIELDS.find((f) => f.name === name)
  if (!f) throw new Error(`no field ${name}`)
  return f
}

describe('save', () => {
  it('writes gold as little endian u32 (the guide example)', () => {
    const view = blank()
    write(view, field('Gold'), 100000)
    expect([...new Uint8Array(view.buffer, 0x2c0, 4)]).toEqual([0xa0, 0x86, 0x01, 0x00])
    expect(read(view, field('Gold'))).toBe(100000)
  })

  it('round-trips a u8 item and rejects out of range values', () => {
    const view = blank()
    write(view, field('Panacea'), 99)
    expect(view.getUint8(0xb30)).toBe(99)
    expect(() => write(view, field('Panacea'), 100)).toThrow()
    expect(() => write(view, field('Holy Egg'), 2)).toThrow()
    expect(() => write(view, field('Gold'), -1)).toThrow()
    expect(() => write(view, field('Gold'), 1.5)).toThrow()
  })

  it('reads and writes the player position as little endian floats, the read value writing back byte for byte', () => {
    const view = new DataView(vms().buffer)
    const x = FIELDS.find((f) => f.group === 'Location' && f.name === 'X') as Field
    expect(FIELDS.filter((f) => f.type === 'f32').map((f) => f.offset)).toEqual([0x2e0, 0x2e4, 0x2e8])
    view.setFloat32(0x2e0, 560.87, true)
    const bytes = view.getUint32(0x2e0)
    // As the input holds it: the string of the number read
    write(view, x, Number(String(read(view, x))))
    expect(view.getUint32(0x2e0)).toBe(bytes)
    expect(read(view, x)).toBe(560.87)
    write(view, x, -2617.5)
    expect(read(view, x)).toBe(-2617.5)
    expect(() => write(view, x, Number.NaN)).toThrow(RangeError)
    expect(() => write(view, x, -2e6)).toThrow(RangeError)
  })

  it('caps books and eggs at one with game limits on, and at the item cap of 99 with them off', () => {
    const view = blank()
    const egg = field('Holy Egg')
    expect(limit(egg, true)).toBe(1)
    expect(limit(egg, false)).toBe(99)
    expect(limit(field('Panacea'), true)).toBe(99)
    expect(FIELDS.filter((f) => f.gameMax === 1).map((f) => f.group)).toEqual([
      ...Array(9).fill('Books'),
      ...Array(10).fill('Eggs'),
    ])
    expect(() => write(view, egg, 2, true)).toThrow()
    write(view, egg, 2, false)
    expect(read(view, egg)).toBe(2)
    expect(() => write(view, egg, 100, false)).toThrow()
  })

  it('lays out each character 0x6C apart, with u16 stats capped at the game limits', () => {
    const view = blank()
    const tio = (name: string) => {
      const f = FIELDS.find((f) => f.group === 'Tio' && f.name === name)
      if (!f) throw new Error(`no Tio ${name}`)
      return f
    }
    // The repo docs' typo: Tio's exp is 4CC, not 3CC
    expect(tio('EXP').offset).toBe(0x4cc)
    expect(tio('Level').offset).toBe(0x4ca)
    write(view, tio('Max HP'), 9999)
    expect(view.getUint16(0x4d4, true)).toBe(9999)
    expect(read(view, tio('Max HP'))).toBe(9999)
    expect(() => write(view, tio('Max HP'), 10000, true)).toThrow(/Tio Max HP/)
    write(view, tio('Max HP'), 0xffff, false)
    expect(() => write(view, tio('Max HP'), 0x10000, false)).toThrow()
    expect(limit(tio('Strength'), true)).toBe(999)
    expect(FIELDS.filter((f) => f.name === 'Level').map((f) => f.group)).toEqual([
      'Ryudo',
      'Elena',
      'Millenia',
      'Roan',
      'Tio',
      'Mareg',
      'King Roan',
    ])
  })

  it('works out level and remaining exp from the exp table on the disc', () => {
    expect(LEVEL_EXP).toHaveLength(99)
    expect(levelFor(0)).toBe(1)
    expect(levelFor(11)).toBe(1)
    expect(levelFor(12)).toBe(2)
    // Real saves: Ryudo at 57 with 129977, the next level at 132481
    expect(levelFor(129977)).toBe(57)
    expect(remainingExp(129977)).toBe(2504)
    expect(levelFor(2500000)).toBe(99)
    expect(remainingExp(3000000)).toBe(0)
    expect(expAgrees(57, 129977, 2504)).toBe(true)
    expect(expAgrees(58, 129977, 2504)).toBe(false)
    expect(expAgrees(57, 129977, 2503)).toBe(false)
  })

  it('reads story progress big endian, and shows characters as they join, one Roan at a time', () => {
    expect(storyProgress(load(vms((v) => v.setUint16(0xebc, 0x3200, false))))).toBe(0x3200)
    expect(metCharacters(0)).toEqual(['Ryudo'])
    // The real Carbo Inn save: Elena just joined
    expect(metCharacters(0x3200)).toEqual(['Ryudo', 'Elena'])
    expect(metCharacters(0x3d54)).toEqual(['Ryudo', 'Elena', 'Millenia', 'Roan', 'Mareg'])
    // Roan says goodbye to become king, and comes back as King Roan after Valmar's Moon
    expect(metCharacters(0x62d4)).toEqual(['Ryudo', 'Elena', 'Millenia', 'Mareg'])
    expect(metCharacters(0x8dcc)).toEqual(['Ryudo', 'Elena', 'Millenia', 'Tio', 'Mareg', 'King Roan'])
    expect(metCharacters(0x9ac4)).toEqual(['Ryudo', 'Elena', 'Millenia', 'Tio', 'Mareg', 'King Roan'])
  })

  it('names story points from the map scripts that set them, and the guide', () => {
    expect(storyPoint(0x3200)).toEqual({
      at: 0x3200,
      rooms: [
        [0x20, 0x00],
        [0x20, 0x10],
      ],
      event: 'Elena joined the party',
      exact: true,
    })
    // Between two points: the last one reached; before a new game's first (10000), none
    expect(storyPoint(0x3201)).toMatchObject({ at: 0x3200, exact: false })
    expect(storyPoint(9999)).toBeUndefined()
    // Every character's join point is one the scripts set
    for (const at of [0x3200, 0x3520, 0x35e8, 0x3d54, 0x62d4, 0x6338, 0x8dcc]) expect(storyPoint(at)?.exact).toBe(true)
  })

  it('knows which rooms exist from the map files on the disc, and names every area the guide does', () => {
    expect(roomExists(0x20, 0x10)).toBe(true) // Carbo Inn
    expect(roomExists(0xa4, 0xf4)).toBe(true) // New Valmar, Room of Chaos
    expect(roomExists(0x20, 0x11)).toBe(false)
    expect(roomExists(0x00, 0x00)).toBe(false)
    expect(roomName(0x20, 0x10)).toBe('CARBO INN')
    expect(roomName(0xa4, 0xf4)).toBe('NEW VALMAR, ROOM OF CHAOS')
    expect(roomName(0x10, 0x00)).toBe('WORLD MAP')
    expect(roomName(0x00, 0x00)).toBeUndefined()
    // Save points: the Room of Chaos has one; Carbo Inn saves through the innkeeper
    expect(savePoint(0xa4, 0xf4)).toEqual([-2600, 100, 600])
    expect(savePoint(0x20, 0x10)).toBeUndefined()
    // Where moving there puts you: a save point first, else the first door (Carbo Inn's, from the village, on the inn
    // floor), else nowhere (the world map)
    expect(roomPosition(0xa4, 0xf4)).toEqual({ kind: 'save point', at: [-2600, 100, 600] })
    expect(roomPosition(0x20, 0x10)).toEqual({ kind: 'entrance', at: [400, 75, 292] })
    expect(roomPosition(0x10, 0x00)).toBeUndefined()
    for (const area of Object.keys(AREAS))
      expect(roomExists(Number(area), 0x00) || roomExists(Number(area), 0x01)).toBe(true)
  })

  it('round-trips the save point name, null padded', () => {
    const view = blank()
    view.setUint8(0x294 + 31, 0x41)
    writeName(view, 'Garlyle Base')
    expect(readName(view)).toBe('Garlyle Base')
    expect(view.getUint8(0x294 + 31)).toBe(0)
    writeName(view, 'x'.repeat(40))
    expect(readName(view)).toBe('x'.repeat(32))
    expect(() => writeName(view, 'héllo')).toThrow()
  })

  it('keeps the header description in step with the save point name, as the game writes it', () => {
    const view = blank()
    writeName(view, 'NEW VALMAR, ROOM OF CHAOS')
    const desc = String.fromCharCode(...new Uint8Array(view.buffer, 0x10, 32))
    expect(desc).toBe('GRANDIA2 NEW VALMAR, ROOM OF CHA')
    writeName(view, 'CARBO INN')
    expect(String.fromCharCode(...new Uint8Array(view.buffer, 0x10, 32))).toBe('GRANDIA2 CARBO INN'.padEnd(32, ' '))
  })

  it('says why a file is not a Grandia II save', () => {
    expect(() => load(new Uint8Array(10))).toThrow(/Not a Dreamcast save/)
    expect(() => load(new Uint8Array(0x1000))).toThrow(/Not a Dreamcast save/)
    const other = vms((v) => new Uint8Array(v.buffer).set(new TextEncoder().encode('SOULCALIBUR     '), 0))
    expect(() => load(other)).toThrow('This is a save for "SOULCALIBUR", not Grandia II')
    const noMagic = vms((v) => v.setUint8(0x280, 0))
    expect(() => load(noMagic)).toThrow(/game data is missing/)
    // The header says 0x1104 bytes are used, so 0x1000 is cut short even though it holds every documented field
    expect(() => load(vms().subarray(0, 0x1000))).toThrow('The save is cut short (4096 of 4356 bytes)')
    expect(() => load(vms().subarray(0, MIN_SIZE - 1))).toThrow(/cut short/)
  })

  it('computes the VMS CRC as CRC-16/CCITT over header, icon and data, CRC field zeroed', () => {
    const bytes = vms()
    const view = new DataView(bytes.buffer)
    expect(crcMatches(view)).toBe(true)
    // The CRC field itself doesn't count, padding after the used 0x1104 bytes doesn't either
    view.setUint16(0x46, 0x1234, true)
    expect(crc(bytes)).toBe(crc(vms()))
    bytes[0x1104] = 7
    expect(crc(bytes)).toBe(crc(vms()))
    expect(crcMatches(view)).toBe(false)
    updateCrc(view)
    expect(crcMatches(view)).toBe(true)
    write(view, field('Gold'), 1)
    expect(crcMatches(view)).toBe(false)
    // Same as textbook CRC-16/XMODEM (check value 0x31C3 for "123456789") over all used bytes. A header saying no
    // icons and 9 data bytes makes those the 0x89 bytes below; its CRC field is already 0
    const check = new Uint8Array(0x89)
    new DataView(check.buffer).setUint32(0x48, 9, true)
    check.set(new TextEncoder().encode('123456789'), 0x80)
    const xmodem = (data: Uint8Array) => {
      let n = 0
      for (const b of data) {
        n ^= b << 8
        for (let i = 0; i < 8; i++) n = n & 0x8000 ? ((n << 1) ^ 0x1021) & 0xffff : (n << 1) & 0xffff
      }
      return n
    }
    expect(xmodem(new TextEncoder().encode('123456789'))).toBe(0x31c3)
    expect(crc(check)).toBe(xmodem(check))
  })

  it('decodes the header icon: ARGB4444 palette at 0x60, 4bpp pixels at 0x80, high nibble on the left', () => {
    const view = load(
      vms((v) => {
        v.setUint16(0x60 + 2 * 1, 0xf00f, true) // entry 1: opaque blue
        v.setUint16(0x60 + 2 * 2, 0x8f80, true) // entry 2: half-transparent orange
        v.setUint8(0x80, 0x12) // pixels 0 and 1
        v.setUint8(0x80 + 16 + 15, 0x01) // row 1, pixels 30 and 31
      }),
    )
    const rgba = icon(view)
    const px = (x: number, y: number) => [...rgba.subarray((y * 32 + x) * 4, (y * 32 + x) * 4 + 4)]
    expect(px(0, 0)).toEqual([0, 0, 255, 255])
    expect(px(1, 0)).toEqual([255, 136, 0, 136])
    expect(px(30, 1)).toEqual([0, 0, 0, 0])
    expect(px(31, 1)).toEqual([0, 0, 255, 255])
  })

  it('shows play time frames as h:mm:ss', () => {
    expect(formatFrames(2901870)).toBe('26:52:09')
    expect(formatFrames(135540)).toBe('1:15:18')
    // A PC save the game's load screen shows as 18:52:05
    expect(formatFrames(2037750)).toBe('18:52:05')
    expect(formatFrames(29)).toBe('0:00:00')
  })

  it('has unique, non-overlapping offsets inside the file', () => {
    const used = new Set<number>()
    for (const f of FIELDS) {
      for (let i = 0; i < { u8: 1, u16: 2, u32: 4, f32: 4 }[f.type]; i++) {
        const at = f.offset + i
        expect(used.has(at), `${f.name} overlaps at ${at.toString(16)}`).toBe(false)
        expect(at).toBeLessThan(MIN_SIZE)
        used.add(at)
      }
    }
  })

  it('loads a PC save, whose header has no icon, CRC or data size, and leaves that header alone', () => {
    // Shaped like the real one: no icon, junk where the Dreamcast data size would be
    const bytes = vms((v) => {
      v.setUint16(0x40, 0, true)
      v.setUint32(0x48, 0x256bb568, true)
    })
    const header = bytes.slice(0, 0x280)
    const view = load(bytes)
    expect(isPc(view)).toBe(true)
    expect(crcMatches(view)).toBe(true)
    writeName(view, 'SOMEWHERE ELSE')
    updateCrc(view)
    expect(readName(view)).toBe('SOMEWHERE ELSE')
    expect(bytes.slice(0, 0x280)).toEqual(header)
    // Any other length means the file was damaged, every offset after the damage moved
    const longer = new Uint8Array(bytes.length + 243)
    longer.set(bytes)
    expect(() => load(longer)).toThrow('This PC save is 4851 bytes, not 4608, so it looks damaged')
    expect(() => load(bytes.subarray(0, MIN_SIZE))).toThrow(/looks damaged/)
  })
})

describe('dci', () => {
  it('tells .dci from .VMS by length and un-reverses 4-byte words', () => {
    const dciLike = new Uint8Array(32 + 512)
    dciLike[0] = 0x33
    expect(isDci(dciLike)).toBe(true)
    expect(isDci(new Uint8Array(512))).toBe(false)
    // The right length alone isn't enough (a 3104-byte font file once passed as one)
    expect(isDci(new Uint8Array(32 + 512))).toBe(false)
    const words = new Uint8Array([4, 3, 2, 1, 8, 7, 6, 5])
    expect([...swapWords(words)]).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(swapWords(swapWords(words))).toEqual(words)
  })
})

describe('fullStat', () => {
  const getter = (view: DataView) => (group: string, name: string) => {
    const f = FIELDS.find((f) => f.group === group && f.name === name)
    if (!f) throw new Error(`no field ${group} ${name}`)
    return read(view, f)
  }
  const set = (view: DataView, group: string, name: string, value: number) => {
    const f = FIELDS.find((f) => f.group === group && f.name === name)
    if (!f) throw new Error(`no field ${group} ${name}`)
    write(view, f, value, false)
  }

  it("matches a real save: Elena's Life Up Lv 4 on Max HP 517 (save-history #25)", () => {
    const name = readdirSync('save-history').find((f) => /_000025_.*\.vms$/i.test(f)) as string
    const view = load(new Uint8Array(readFileSync(`save-history/${name}`)))
    expect(fullStat(getter(view), 'Elena', 'HP')).toBe(917)
  })

  it('adds every equipped Life Up within Skill Slots, up to the cap', () => {
    const view = blank()
    set(view, 'Ryudo', 'Max HP', 500)
    set(view, 'Ryudo', 'Skill Slots', 2)
    // Life Up is each of these books' first skill
    set(view, 'Ryudo', 'Skill 1 Book', BOOK_RECORD)
    set(view, 'Ryudo', 'Skill 1', 0)
    set(view, 'Ryudo', 'Skill 2 Book', BOOK_RECORD + 2)
    set(view, 'Ryudo', 'Skill 2', 0)
    set(view, 'Skill Books', 'Adventure Book 1 Level', 5)
    set(view, 'Skill Books', 'Book of Warriors 1 Level', 1)
    const get = getter(view)
    expect(fullStat(get, 'Ryudo', 'HP')).toBe(500 + 800 + 50)
    expect(fullStat(get, 'Ryudo', 'MP')).toBe(get('Ryudo', 'Max MP'))
    // A slot past Skill Slots doesn't count
    set(view, 'Ryudo', 'Skill Slots', 1)
    expect(fullStat(get, 'Ryudo', 'HP')).toBe(1300)
    set(view, 'Ryudo', 'Max HP', 9500)
    expect(fullStat(get, 'Ryudo', 'HP')).toBe(9999)
  })
})

it('stats grow by a fixed amount each level, per character', () => {
  // Starting stats, then real saves (save-history), and the last level
  expect(levelStats(1, 1)).toEqual([300, 60, 70, 75, 65, 70, 60, 60, 90])
  expect(levelStats(0, 24)).toEqual([925, 90, 114, 141, 124, 92, 81, 100, 99])
  expect(levelStats(2, 25)).toEqual([883, 138, 102, 113, 103, 88, 69, 150, 95])
  expect(levelStats(5, 13)).toEqual([796, 42, 84, 125, 100, 71, 82, 45, 56])
  expect(levelStats(4, 99)).toEqual([5200, 320, 350, 300, 310, 160, 140, 300, 300])
  // King Roan grows as Roan does
  expect(levelStats(6, 40)).toEqual(levelStats(3, 40))
})

it('skill slots come one every 10 levels, up to 6', () => {
  expect([1, 9, 10, 19, 20, 46, 50, 99].map(skillSlotsFor)).toEqual([1, 1, 2, 2, 3, 5, 6, 6])
})
