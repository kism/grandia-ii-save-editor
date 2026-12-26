// Test saves built from scratch, for Vitest and Playwright: the real ones in saves/ are third-party and gitignored.
import {
  ABILITY_BLOCKS,
  CHARACTERS,
  field,
  GROWING,
  levelStats,
  STARTING,
  swapWords,
  updateCrc,
  write,
} from '../src/save.ts'

// A minimal Grandia II VMS shaped like the real ones: 9 blocks, one icon, 0xE84 bytes of game data, correct CRC
export function vms(edit?: (view: DataView) => void): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(9 * 512)
  const ascii = (at: number, text: string) => bytes.set(new TextEncoder().encode(text), at)
  ascii(0x00, 'GRANDIA2        ')
  ascii(0x10, 'GRANDIA2 CARBO INN'.padEnd(32, ' '))
  ascii(0x280, 'GrandiaBupData')
  ascii(0x294, 'CARBO INN')
  const view = new DataView(bytes.buffer)
  view.setUint16(0x40, 1, true)
  view.setUint32(0x48, 0xe84, true)
  // Carbo Village (0x20), room 0x10, as the real Carbo Inn save: a room the disc has
  view.setUint8(0xeb9, 0x20)
  view.setUint8(0xeb8, 0x10)
  // Story progress past everyone joining (big endian), so every character's window shows; Roan's is then King Roan's
  view.setUint16(0xebc, 0x9a4c, false)
  // and all but the first Roan in the party
  view.setUint8(0xfb4, 0xee)
  // Every character at level 1 with no exp, 12 to the next level, as the game's exp table has it, and one skill slot
  for (let i = 0; i < 7; i++) {
    view.setUint8(0x308 + i * 0x6c + 0x12, 1)
    view.setUint32(0x308 + i * 0x6c + 0x18, 12, true)
    view.setUint8(0x308 + i * 0x6c + 0x4c, 1)
  }
  // and that level's stats
  CHARACTERS.forEach((who, i) => {
    for (const [k, stat] of GROWING.entries()) write(view, field(who, stat), levelStats(i, 1)[k])
  })
  // Every move, Mana Egg spell and skill book slot as a new game has them
  for (const [kind, [at, size]] of Object.entries(ABILITY_BLOCKS))
    STARTING[kind as keyof typeof STARTING].forEach((block, i) => {
      bytes.set(block, at + size * i)
    })
  edit?.(view)
  updateCrc(view)
  return bytes
}

// The .dci of a VMS: its directory entry, then the VMS with every 4-byte word reversed
export function dci(file: Uint8Array, name = 'GRANDIA2_000'): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(32 + file.length)
  out[0] = 0x33
  out.set(new TextEncoder().encode(name), 4)
  out[0x18] = file.length / 512
  out.set(swapWords(file), 32)
  return out
}

// An empty formatted VMU: FAT at block 254, one directory block at 253, 200 free user blocks
export function emptyVmu(): Uint8Array<ArrayBuffer> {
  const img = new Uint8Array(256 * 512)
  const root = 255 * 512
  img[root + 0x46] = 254
  img[root + 0x4a] = 253
  img[root + 0x4c] = 1
  img[root + 0x50] = 200
  const fat = 254 * 512
  img.fill(0xff, fat, fat + 512)
  for (let b = 0; b < 200; b++) img.set([0xfc, 0xff], fat + b * 2)
  return img
}
