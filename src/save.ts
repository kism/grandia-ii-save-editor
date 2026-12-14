// Offsets from Retro-Game-Save-Documentation/dreamcast/grandia-ii. All integers are little endian.

export type Field = { group: string; name: string; offset: number; type: 'u8' | 'u32'; max: number }

const U32_MAX = 0xffffffff
// The guide: over 99 of an item crashes the game when selling. Books and eggs only ever come one at a time.
const ITEM_MAX = 99

const u32 = (group: string, name: string, offset: number): Field => ({ group, name, offset, type: 'u32', max: U32_MAX })
const items = (group: string, max: number, list: [string, number][]): Field[] =>
  list.map(([name, offset]) => ({ group, name, offset, type: 'u8', max }))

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
  u32('Metadata', 'Play Time', 0x290),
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
  ...items('Books', 1, [
    ['Adventure Book', 0xae7],
    ['Book of Wizards', 0xae8],
    ['Book of Warriors', 0xae9],
    ['Book of Priests', 0xaea],
    ['Book of Gales', 0xaeb],
    ['Book of Swords', 0xaec],
    ['Book of War', 0xaed],
    ['Book of Sages', 0xaee],
    ['Book of Learning', 0xaef],
  ]),
  ...items('Eggs', 1, [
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
  ]),
]

export const NAME_OFFSET = 0x294
export const NAME_LENGTH = 0x20
// End of the inventory area (AB0 - DDF), the furthest anything documented reaches
export const MIN_SIZE = 0xde0

// A .dci is the save's 32-byte VMU directory entry, then the save with every 4-byte word reversed.
// A .VMS is whole 512-byte blocks, so the length tells them apart.
export const DCI_HEADER = 32
export const isDci = (bytes: Uint8Array) => bytes.length % 512 === DCI_HEADER
// Reverses each 4-byte word; its own inverse
export function swapWords(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(bytes.length)
  for (let i = 0; i < bytes.length; i++) out[i] = bytes[i ^ 3]
  return out
}

// Throws if the file is too small to hold the documented fields
export function load(bytes: Uint8Array) {
  if (bytes.length < MIN_SIZE) throw new Error(`Too small for a Grandia II save (${bytes.length} bytes)`)
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

export const read = (view: DataView, f: Field) =>
  f.type === 'u8' ? view.getUint8(f.offset) : view.getUint32(f.offset, true)

export function write(view: DataView, f: Field, value: number) {
  if (!Number.isInteger(value) || value < 0 || value > f.max) throw new RangeError(`${f.name}: ${value} out of range`)
  if (f.type === 'u8') view.setUint8(f.offset, value)
  else view.setUint32(f.offset, value, true)
}

export function readName(view: DataView) {
  const bytes = new Uint8Array(view.buffer, view.byteOffset + NAME_OFFSET, NAME_LENGTH)
  const end = bytes.indexOf(0)
  return String.fromCharCode(...bytes.subarray(0, end === -1 ? NAME_LENGTH : end))
}

// Printable ASCII only, truncated to fit, null padded
export function writeName(view: DataView, name: string) {
  if (!/^[\x20-\x7e]*$/.test(name)) throw new RangeError('Save point name must be plain ASCII')
  for (let i = 0; i < NAME_LENGTH; i++) view.setUint8(NAME_OFFSET + i, i < name.length ? name.charCodeAt(i) : 0)
}
