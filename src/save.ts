// Offsets from Retro-Game-Save-Documentation/dreamcast/grandia-ii. All integers are little endian.

// frames: a count of 1/60 s frames, shown as h:mm:ss beside the input.
// gameMax: the most regular play gives you, enforced unless the user turns that check off (main.ts); max always holds
export type Field = {
  group: string
  name: string
  offset: number
  type: 'u8' | 'u32'
  max: number
  gameMax?: number
  frames?: true
}

const U32_MAX = 0xffffffff
// The guide: over 99 of an item crashes the game when selling, so that holds even with the in-game limits off.
// Regular play only gives one of each book and egg (their gameMax).
const ITEM_MAX = 99

const u32 = (group: string, name: string, offset: number): Field => ({ group, name, offset, type: 'u32', max: U32_MAX })
const items = (group: string, max: number, list: [string, number][], gameMax?: number): Field[] =>
  list.map(([name, offset]) => ({ group, name, offset, type: 'u8', max, gameMax }))

// Characters are 0x6C apart. The docs list Tio's current exp at 3CC, a typo for 4CC.
const exp = (
  [
    ['Ryudo', 0x31c],
    ['Elena', 0x388],
    ['Millenia', 0x3f4],
    ['Roan', 0x460],
    ['Tio', 0x4cc],
    ['Mareg', 0x538],
  ] as const
).flatMap(([name, offset]) => [
  u32('Experience', `${name} current`, offset),
  u32('Experience', `${name} remaining`, offset + 4),
])

export const FIELDS: Field[] = [
  u32('Currency', 'Gold', 0x2c0),
  u32('Currency', 'Special Coins', 0x2c4),
  u32('Currency', 'Magic Coins', 0x2c8),
  { ...u32('Metadata', 'Play Time', 0x290), frames: true },
  ...exp,
  ...items('Consumables', ITEM_MAX, [
    ['Miracle Elixir', 0xb2d],
    ["Hero's Elixir", 0xb2e],
    ['Mystic Potion', 0xb19],
    ['Indigo Potion', 0xb4b],
    ['Golden Potion', 0xb41],
    ['Panacea', 0xb30],
  ]),
  ...items('Weapons', ITEM_MAX, [
    ['Granasaber', 0xbe1],
    ['Holy Ghost Staff', 0xbff],
    ['Black Angel Bow', 0xc1d],
    ['Brave Dirk', 0xc3b],
    ['Soul Eater', 0xc3f],
    ['Phoenix Ring', 0xc59],
    ['Leo Rex Battleaxe', 0xc77],
  ]),
  ...items('Armor', ITEM_MAX, [
    ['Holy Sword Armor', 0xca9],
    ["Hero's Cuirass", 0xcbd],
    ['Valcyre Dress', 0xcc7],
    ['Priestess Robe', 0xcd1],
    ['Sun Robe', 0xcdb],
  ]),
  ...items('Headgear', ITEM_MAX, [
    ['God of War Helm', 0xcef],
    ['Holy Crown', 0xd03],
    ['Illusion Bandanna', 0xd17],
    ['Sages Hat', 0xd2b],
  ]),
  ...items('Footwear', ITEM_MAX, [
    ['Lion Boots', 0xd3f],
    ['Glass Slippers', 0xd53],
    ['Ogre Shoes', 0xd5d],
  ]),
  ...items('Accessories', ITEM_MAX, [
    ['Demon Necklace', 0xd7c],
    ['Energy Charm', 0xd7e],
    ['Soul of Asura', 0xd80],
    ['Dragon Scales', 0xd88],
    ['Meteor Earrings', 0xd8c],
    ['Jet Black Cape', 0xd98],
    ["King's Pride", 0xd84],
    ['Mana Crystals', 0xd7b],
    ["Angel's Ring", 0xd82],
    ['Mystic Veil', 0xdad],
    ['Heracles Belt', 0xdc1],
    ['Shoguns Brace', 0xdc5],
    ['Sonic Belt', 0xdca],
  ]),
  ...items('Valuables', ITEM_MAX, [
    ['Debug HP/MP/SC +', 0xab5],
    ['Debug Stats +', 0xab6],
    ['Seed of Life', 0xaf1],
    ['Seed of Spells', 0xaf2],
    ['Seed of Moves', 0xaf3],
    ['Seed of Power', 0xaf4],
    ['Seed of Defense', 0xaf5],
    ['Seed of Swift', 0xaf6],
    ['Seed of Running', 0xaf7],
    ['Seed of Magic', 0xaf8],
    ['Seed of Psyche', 0xaf9],
    ['All-Around Seed', 0xafa],
    ['Omnipotent Seed', 0xafb],
    ['Lore of Moves', 0xafc],
    ['Lore of Magic', 0xafd],
    ['Miracle Scales', 0xb05],
    ['Soul of a Hero', 0xb06],
    ['Astral Miracle', 0xb07],
    ['Ethereal Miracle', 0xb08],
  ]),
  ...items(
    'Books',
    ITEM_MAX,
    [
      ['Adventure Book', 0xae7],
      ['Book of Wizards', 0xae8],
      ['Book of Warriors', 0xae9],
      ['Book of Priests', 0xaea],
      ['Book of Gales', 0xaeb],
      ['Book of Swords', 0xaec],
      ['Book of War', 0xaed],
      ['Book of Sages', 0xaee],
      ['Book of Learning', 0xaef],
    ],
    1,
  ),
  ...items(
    'Eggs',
    ITEM_MAX,
    [
      ['Holy Egg', 0xd71],
      ['Chaos Egg', 0xd72],
      ['Mist Egg', 0xd73],
      ['Gravity Egg', 0xd74],
      ['Soul Egg', 0xd75],
      ['Star Egg', 0xd76],
      ['Tutor Egg', 0xd77],
      ['Change Egg', 0xd78],
      ['Fairy Egg', 0xd79],
      ['Dragon Egg', 0xd7a],
    ],
    1,
  ),
]

export const NAME_OFFSET = 0x294
export const NAME_LENGTH = 0x20
// End of the inventory area (AB0 - DDF), the furthest anything documented reaches
export const MIN_SIZE = 0xde0

// A .dci is the save's 32-byte VMU directory entry (0x33 for a data file), then the save with every 4-byte word
// reversed. A .VMS is whole 512-byte blocks, so the length and that first byte tell them apart.
export const DCI_HEADER = 32
export const isDci = (bytes: Uint8Array) => bytes.length % 512 === DCI_HEADER && bytes[0] === 0x33
// Reverses each 4-byte word; its own inverse
export function swapWords(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(bytes.length)
  for (let i = 0; i < bytes.length; i++) out[i] = bytes[i ^ 3]
  return out
}

// The VMS header the Dreamcast BIOS reads: descriptions, icon count, CRC and data size, then the icon, then the game's
// own data. Grandia II saves have one icon, so its data (and every offset in FIELDS) starts at 0x280.
const SHORT_DESC = 0x00 // 16 bytes, "GRANDIA2" padded with spaces
const LONG_DESC = 0x10 // 32 bytes, "GRANDIA2 <save point name>" cut to fit, space padded; the BIOS file manager shows it
const ICONS = 0x40
const CRC = 0x46
const DATA_SIZE = 0x48
const DATA = 0x280
const MAGIC = 'GrandiaBupData'
const ascii = (bytes: Uint8Array, at: number, length: number) =>
  String.fromCharCode(...bytes.subarray(at, at + length)).replace(/[\0 ]+$/, '')

// PC (Anniversary Edition) saves keep "GRANDIA2" at 0x00 and the same data at 0x280, but the rest of their header is
// their own (no icon, CRC or data size; 0x90-0x27F is leftover memory). A Dreamcast Grandia save always has one icon
export const isPc = (view: DataView) => view.getUint16(ICONS, true) === 0

// Header, icon and data: what the CRC covers. The rest of the last 512-byte block is padding
const usedLength = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return 0x80 + 0x200 * view.getUint16(ICONS, true) + view.getUint32(DATA_SIZE, true)
}

// CRC-16/CCITT (XMODEM) over the used bytes with the CRC field zeroed, as the BIOS checks it. Matches real saves
export function crc(bytes: Uint8Array): number {
  let n = 0
  for (let i = 0; i < usedLength(bytes); i++) {
    n ^= (i === CRC || i === CRC + 1 ? 0 : bytes[i]) << 8
    for (let bit = 0; bit < 8; bit++) n = n & 0x8000 ? ((n << 1) ^ 0x1021) & 0xffff : (n << 1) & 0xffff
  }
  return n
}

export const crcMatches = (view: DataView) =>
  isPc(view) || crc(new Uint8Array(view.buffer, view.byteOffset, view.byteLength)) === view.getUint16(CRC, true)

// Call last before saving: every edit changes it
export const updateCrc = (view: DataView) =>
  isPc(view) || view.setUint16(CRC, crc(new Uint8Array(view.buffer, view.byteOffset, view.byteLength)), true)

// Throws, with a message for the person who dropped the file, unless this is a whole Grandia II VMS
export function load(bytes: Uint8Array) {
  const desc = bytes.length >= 0x80 ? ascii(bytes, SHORT_DESC, 16) : ''
  if (desc !== 'GRANDIA2') {
    // Another game's save still has a printable description where Grandia's says GRANDIA2
    if (/^[\x20-\x7e]+$/.test(desc)) throw new Error(`This is a save for "${desc}", not Grandia II`)
    throw new Error('Not a Dreamcast save file. Drop a Grandia II .VMS, .dci or VMU image (vmu_save_A1.bin)')
  }
  if (bytes.length < DATA + MAGIC.length || ascii(bytes, DATA, MAGIC.length) !== MAGIC)
    throw new Error('This says it is Grandia II, but its game data is missing or in an unknown layout')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const expected = isPc(view) ? MIN_SIZE : Math.max(usedLength(bytes), MIN_SIZE)
  if (bytes.length < expected)
    throw new Error(`The save is cut short (${bytes.length} of ${expected} bytes). Was the download incomplete?`)
  return view
}

export const read = (view: DataView, f: Field) =>
  f.type === 'u8' ? view.getUint8(f.offset) : view.getUint32(f.offset, true)

// The cap for a field: its in-game limit when gameLimits is on, else the hard one
export const limit = (f: Field, gameLimits: boolean) => (gameLimits ? (f.gameMax ?? f.max) : f.max)

export function write(view: DataView, f: Field, value: number, gameLimits = true) {
  if (!Number.isInteger(value) || value < 0 || value > limit(f, gameLimits))
    throw new RangeError(`${f.name}: ${value} out of range`)
  if (f.type === 'u8') view.setUint8(f.offset, value)
  else view.setUint32(f.offset, value, true)
}

export function readName(view: DataView) {
  const bytes = new Uint8Array(view.buffer, view.byteOffset + NAME_OFFSET, NAME_LENGTH)
  const end = bytes.indexOf(0)
  return String.fromCharCode(...bytes.subarray(0, end === -1 ? NAME_LENGTH : end))
}

// Printable ASCII only, truncated to fit, null padded. Also rewrites the header's description to match, as the game does
export function writeName(view: DataView, name: string) {
  if (!/^[\x20-\x7e]*$/.test(name)) throw new RangeError('Save point name must be plain ASCII')
  for (let i = 0; i < NAME_LENGTH; i++) view.setUint8(NAME_OFFSET + i, i < name.length ? name.charCodeAt(i) : 0)
  // ponytail: PC header left as is (its description sits at 0x12 and 0x70); rewrite it too if the PC menu shows it
  if (isPc(view)) return
  const desc = `GRANDIA2 ${name}`.slice(0, 32).padEnd(32, ' ')
  for (let i = 0; i < 32; i++) view.setUint8(LONG_DESC + i, desc.charCodeAt(i))
}

// 2901870 frames -> "13:26:58"
export function formatFrames(frames: number) {
  const s = Math.floor(frames / 60)
  return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

// The save's icon from its VMS header, as 32x32 RGBA for an ImageData: 16 ARGB4444 palette entries at 0x60, then
// 32x32 at 4bpp from 0x80, the high nibble being the left pixel. The game picks one of its character icons per save
export function icon(view: DataView): Uint8ClampedArray<ArrayBuffer> {
  const rgba = new Uint8ClampedArray(32 * 32 * 4)
  for (let i = 0; i < 32 * 32; i++) {
    const byte = view.getUint8(0x80 + (i >> 1))
    const c = view.getUint16(0x60 + 2 * (i % 2 ? byte & 15 : byte >> 4), true)
    rgba.set([((c >> 8) & 15) * 17, ((c >> 4) & 15) * 17, (c & 15) * 17, (c >> 12) * 17], i * 4)
  }
  return rgba
}
