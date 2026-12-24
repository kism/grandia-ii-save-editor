import startingTable from './abilities.json' with { type: 'json' }
import entrances from './entrances.json' with { type: 'json' }
import itemTable from './items.json' with { type: 'json' }
import levelGains from './level-gains.json' with { type: 'json' }
import magicTable from './magic.json' with { type: 'json' }
import maps from './maps.json' with { type: 'json' }
import roomNames from './room-names.json' with { type: 'json' }
import savePoints from './save-points.json' with { type: 'json' }
import skillTable from './skills.json' with { type: 'json' }
import storyTable from './story.json' with { type: 'json' }
import { t } from './strings.ts'

// Offsets from Retro-Game-Save-Documentation/dreamcast/grandia-ii, and Cofeiini's Steam guide "Dissecting Grandia 2
// save data for editing" (character stats, Hard Mode, every item). All integers are little endian.
// Item names are the game's own, as in src/items.json (ripped from the disc; tests/items.test.ts holds them to it),
// cramped spellings like "BlackQuartz Mail" included. The two debug items keep descriptive names.

// frames: a count of 1/30 s frames, shown as h:mm:ss beside the input.
// gameMax: the most regular play gives you, enforced unless "Allow dangerous edits" (main.ts); max always holds
// extra: an item past the hand-picked useful ones, shown only with "Show every item" (main.ts)
// slot: an equipment slot, holding an item's record number (0 empty); slot is the item type it takes (4 weapon to 9
// Mana Egg, equipOptions)
// picker: set through one of main.ts's pickers (moves, egg magic, skill books, equipped skills, story), so its number
// row stays hidden
// bigEndian: stored big endian (story progress); everything else is little endian
// f32: a float, any value from min to max (integers have min 0)
export type Field = {
  group: string
  name: string
  offset: number
  type: 'u8' | 'u16' | 'u32' | 'f32'
  min?: number
  max: number
  gameMax?: number
  frames?: true
  extra?: true
  slot?: number
  picker?: 'moves' | 'magic' | 'skills' | 'equipped' | 'story'
  bigEndian?: true
}

const U16_MAX = 0xffff
const U32_MAX = 0xffffffff
// The guide: over 99 of an item crashes the game when selling, so that holds even with the in-game limits off.
// Regular play only gives one of each book and egg (their gameMax).
const ITEM_MAX = 99

const u32 = (group: string, name: string, offset: number, gameMax?: number): Field => ({
  group,
  name,
  offset,
  type: 'u32',
  max: U32_MAX,
  gameMax,
})
const items = (group: string, max: number, list: [string, number][], gameMax?: number): Field[] =>
  list.map(([name, offset]) => ({ group, name, offset, type: 'u8', max, gameMax }))
const extra = (group: string, list: [string, number][]): Field[] =>
  items(group, ITEM_MAX, list).map((f) => ({ ...f, extra: true }))

// Each character is a 0x6C-byte block from 0x308. The repo docs list Tio's current exp at 3CC, a typo for 4CC.
// gameMax: the game's caps, per the guide (level 99, HP 9999, the rest 999; 6 skill slots is the most seen)
const character = (group: string, i: number): Field[] => {
  const at = 0x308 + i * 0x6c
  const f = (name: string, offset: number, type: 'u8' | 'u16' | 'u32', gameMax?: number): Field => ({
    group,
    name,
    offset: at + offset,
    type,
    max: { u8: 0xff, u16: U16_MAX, u32: U32_MAX }[type],
    gameMax,
  })
  return [
    f('Level', 0x12, 'u8', 99),
    f('EXP', 0x14, 'u32'),
    f('Remaining EXP', 0x18, 'u32'),
    // Current before max: main.ts puts each "Max" input on the row before it, as "HP value / max". The max is before
    // skills: the game adds equipped skills (Life Up +800 HP at level 5) when it loads, so current can be above it
    // (fullStat)
    f('HP', 0x1e, 'u16', 9999),
    f('Max HP', 0x1c, 'u16', 9999),
    f('MP', 0x22, 'u16', 999),
    f('Max MP', 0x20, 'u16', 999),
    f('SP', 0x26, 'u16', 999),
    f('Max SP', 0x24, 'u16', 999),
    ...['Strength', 'Vitality', 'Agility', 'Speed', 'Magic', 'Mentality'].map((name, j) =>
      f(name, 0x28 + 2 * j, 'u16', 999),
    ),
    f('Skill Slots', 0x4c, 'u8', 6),
    // Equipped skills: six skill books (their item record numbers, 0 for none) from +0x4D, and which of each book's
    // skills (0-5) from +0x53. Set through main.ts's Skills picker
    ...Array.from({ length: 6 }, (_, j): Field[] => [
      { group, name: `Skill ${j + 1} Book`, offset: at + 0x4d + j, type: 'u8', max: 0xff, picker: 'equipped' },
      { group, name: `Skill ${j + 1}`, offset: at + 0x53 + j, type: 'u8', max: 0xff, gameMax: 5, picker: 'equipped' },
    ]).flat(),
    ...moves(group, i),
    // Equipment, set through main.ts's picker rather than a number box
    ...SLOTS.map(
      (name, j): Field => ({ group, name, offset: at + 0x40 + 2 * j, type: 'u16', max: ITEM_RECORDS, slot: 4 + j }),
    ),
  ]
}

// Ability slots: blocks of 4-byte slots (ability id, level 0-5, then the game's own data, such as the points a spell
// needs to unlock), one block per character (moves), Mana Egg (magic) or skill book (skills): [first block, block size]
export const ABILITY_BLOCKS = { moves: [0x5fc, 0x18], magic: [0x6ec, 0x48], skills: [0x9d4, 0x18] } as const
type Kind = keyof typeof ABILITY_BLOCKS
// What a new game puts in each block (abilities.json, from the disc), byte for byte. Play only raises the levels: every
// real save holds the same ability in every slot
export const STARTING = startingTable as Record<Kind, number[][]>
const learned = (group: string, picker: Field['picker'], name: string, at: number, count: number): Field[] =>
  Array.from({ length: count }, (_, j): Field[] => [
    { group, name: `${name} ${j + 1}`, offset: at + 4 * j, type: 'u8', max: 0xff, picker },
    { group, name: `${name} ${j + 1} Level`, offset: at + 4 * j + 1, type: 'u8', max: 0xff, gameMax: 5, picker },
  ]).flat()
// Special moves: six slots per character, 0x18 bytes each from 0x5FC
const moves = (group: string, i: number) => learned(group, 'moves', 'Move', block('moves', i), 6)
const block = (kind: Kind, i: number) => ABILITY_BLOCKS[kind][0] + ABILITY_BLOCKS[kind][1] * i
// Mana Egg magic: 18 spell slots per egg, 0x48 bytes each from 0x6EC, in the item table's egg order
export const EGGS = ['Holy', 'Chaos', 'Mist', 'Gravity', 'Soul', 'Star', 'Tutor', 'Change', 'Fairy', 'Dragon']
const eggMagic = EGGS.flatMap((egg, i) => learned('Mana Egg Magic', 'magic', `${egg} Egg`, block('magic', i), 18))

// The game's magic and special moves table (magic.json, keyed by record number): spells 1-40, then six records of
// moves per character from 61, in CHARACTERS order
export const ABILITIES = magicTable as Record<string, { name: string; description: string }>

// Skill books: six skill slots each, 0x18 bytes each from 0x9D4, in the item table's book order (tutorial book last).
// A book's item record number is what a character's skill book slots hold
export const BOOKS = [
  'Adventure Book',
  'Book of Wizards',
  'Book of Warriors',
  'Book of Priests',
  'Book of Gales',
  'Book of Swords',
  'Book of War',
  'Book of Sages',
  'Book of Learning',
]
export const BOOK_RECORD = 0xae7 - 0xab4
const bookSkills = BOOKS.flatMap((book, i) => learned('Skill Books', 'skills', book, block('skills', i), 6))
// The game's skill table (skills.json, keyed by record number: the 32 skills)
export const SKILLS = skillTable as Record<string, { name: string; description: string }>
// What can go in slot `slot` of block n (character, egg or book): with game limits, only what the game put there (0
// for a slot it leaves empty); without, any ability of the kind (spells are records 1-40, moves 61 on) or none
export const abilityOptions = (kind: Kind, n: number, slot: number, gameLimits: boolean): number[] => {
  if (gameLimits) return [STARTING[kind][n][4 * slot]]
  const ids = Object.keys(kind === 'skills' ? SKILLS : ABILITIES).map(Number)
  return [0, ...(kind === 'skills' ? ids : ids.filter((id) => (kind === 'moves' ? id >= 61 : id <= 40)))]
}

// The game's item table (items.json), keyed by save offset. An item's record number is its offset less ITEM_SAVE
export type Item = { name: string; description: string; type: number; icon: number; equip?: number }
export const ITEMS = itemTable as Record<string, Item>
export const ITEM_SAVE = 0xab4
const ITEM_RECORDS = 0xdd2 - ITEM_SAVE
export const itemByRecord = (record: number): Item | undefined => ITEMS[`0x${(ITEM_SAVE + record).toString(16)}`]
const SLOTS = ['Weapon', 'Armor', 'Headgear', 'Footwear', 'Accessory', 'Mana Egg']

// What character n (CHARACTERS order) can put in a slot of item type `slot`, as record numbers: with game limits, only
// what the game lets them equip (each item's equip mask, bit n); without, any item of that type
export const equipOptions = (character: number, slot: number, gameLimits: boolean) =>
  Object.entries(ITEMS)
    .filter(([, it]) => it.type === slot && (!gameLimits || ((it.equip ?? 0) >> character) & 1))
    .map(([offset]) => Number(offset) - ITEM_SAVE)
// Total exp at the start of each level, from level 1 (index 0) to 99, the same for every character. From the three
// identical tables in /BTL/SYS.AFS on the disc (24-byte records per level, this at +8); every real save matches it
export const LEVEL_EXP = [
  0, 12, 30, 56, 92, 140, 202, 281, 379, 496, 634, 798, 991, 1213, 1479, 1794, 2159, 2584, 3064, 3604, 4200, 4864, 5587,
  6385, 7254, 8205, 9236, 10364, 11604, 12961, 14453, 16079, 17859, 19808, 21903, 24144, 26530, 29047, 31677, 34438,
  37309, 40280, 43340, 46507, 49800, 53274, 56973, 60893, 65087, 69637, 74642, 80197, 86418, 93416, 101253, 110187,
  120461, 132481, 146424, 162876, 181960, 204383, 231178, 263332, 301756, 347864, 402963, 468415, 533950, 599485,
  665020, 730555, 796090, 861625, 927160, 992695, 1058230, 1123765, 1189300, 1254835, 1320370, 1385905, 1451440,
  1516975, 1582510, 1648045, 1713580, 1779115, 1844650, 1910185, 1975720, 2041255, 2106790, 2172325, 2237860, 2303395,
  2368930, 2434465, 2500000,
]
// The level a total exp reaches, 1 to 99
export const levelFor = (exp: number) => Math.max(1, LEVEL_EXP.filter((start) => start <= exp).length)
// What the game stores as Remaining EXP: to the next level, 0 at 99
export const remainingExp = (exp: number) => Math.max(0, (LEVEL_EXP[levelFor(exp)] ?? exp) - exp)
// Skill slots come with level: one, and another every 10 levels, up to 6 (every save seen: 1 at 1-9, 2 at 10-19, 5 at
// 46-47)
export const skillSlotsFor = (level: number) => Math.min(6, 1 + Math.floor(level / 10))
// The stats that grow with level, and what character n's (CHARACTERS order) are at a level from levels alone. The game
// adds a fixed gain each level (level-gains.json, from the disc; every save-history character matches), so whatever a
// save has beyond this came from Seeds or editing
export const GROWING = [
  'Max HP',
  'Max MP',
  'Max SP',
  'Strength',
  'Vitality',
  'Agility',
  'Speed',
  'Magic',
  'Mentality',
] as const
export const levelStats = (character: number, level: number) =>
  GROWING.map((_, k) => levelGains[character].slice(0, level).reduce((sum, gains) => sum + gains[k], 0))
// A character's level, exp and remaining exp agree with each other, as the game keeps them
export const expAgrees = (level: number, exp: number, remaining: number) =>
  level === levelFor(exp) && remaining === remainingExp(exp)

export const CHARACTERS = ['Ryudo', 'Elena', 'Millenia', 'Roan', 'Tio', 'Mareg', 'King Roan']

// Where the save puts you: area at 0xEB9, room at 0xEB8. Areas named in Cofeiini's guide; the disc has more (world
// map and the like?) that it doesn't name. Moving puts the player (floats at 0x2E0) at the room's save point or
// entrance where it has one (roomPosition); a bad spot can still leave you stuck, so the editor hides this behind a
// warning
export const AREAS: Record<number, string> = {
  32: 'Carbo Village',
  40: 'Garmia Tower',
  44: 'Inor Mountains',
  48: 'Agear Village',
  52: 'Durham Cave',
  56: 'Baked Plains',
  60: 'Liligue City',
  64: 'Liligue Cave',
  68: 'Lumir Forest',
  76: 'Mirumu Village',
  80: "Mysterious Fissure / Aira's Space",
  84: 'St. Heim Mountains',
  88: 'St. Heim Papal State',
  92: 'Cathedral',
  96: 'Raul Hills',
  100: 'Cyrum Kingdom',
  102: 'Cyrum Castle, Secret Passage',
  104: 'Cyrum Castle',
  108: 'Underground Plant',
  112: 'Cyrum Kingdom (Revisit)',
  120: 'Ceceile Reef',
  124: 'Garlan Village',
  128: 'Grail Mountain Road',
  136: 'Ghoss Forest',
  140: 'Nanan Village',
  144: 'The Great Rift',
  146: "Demon's Law",
  152: "Valmar's Body",
  156: "Valmar's Moon",
  160: 'Birthplace of the Gods',
  164: 'New Valmar',
  208: 'Witt Forest',
}
// A room with a map on the disc (src/maps.json, one /MAP/AREAROOM.AFS each)
export const roomExists = (area: number, room: number) =>
  (maps as Record<string, number[]>)[`0x${area.toString(16)}`]?.includes(room) ?? false

// The room's location name, as the game writes it for the save point name (src/room-names.json, from the PC
// version's map scripts). A few cutscene rooms have none
const roomKey = (area: number, room: number) =>
  `${area.toString(16).padStart(2, '0')}${room.toString(16).padStart(2, '0')}`.toUpperCase()
export const roomName = (area: number, room: number): string | undefined =>
  (roomNames as Record<string, string>)[roomKey(area, room)]

// Where a room's save point stands (x, y, z), from the PC map scripts (extract script save_points()). 52 rooms have
// one; inns save through the innkeeper instead and have none
export const savePoint = (area: number, room: number): number[] | undefined =>
  (savePoints as Record<string, number[]>)[roomKey(area, room)]

// Where a room's first door puts you (extract script entrances()): a spot to stand in 210 rooms
export const entrance = (area: number, room: number): number[] | undefined =>
  (entrances as Record<string, number[]>)[roomKey(area, room)]

// Where moving to a room puts the player: its save point, else its entrance. 223 of the 255 rooms; the rest are the
// world map and story scenes, where the position is left alone
export const roomPosition = (area: number, room: number) => {
  const point = savePoint(area, room)
  if (point) return { kind: 'save point', at: point } as const
  const door = entrance(area, room)
  return door && ({ kind: 'entrance', at: door } as const)
}

// Every room on the disc, by area then room
export const ROOMS = Object.entries(maps as Record<string, number[]>).flatMap(([a, rooms]) =>
  rooms.map((room) => ({ area: Number(a), room })),
)

// Story progress: a big-endian u16 at 0xEBC that only goes up as the plot moves on. Cofeiini's guide lists some values,
// including when each character joins. Roan says goodbye at 0x62D4 to become king, and from then on his block is
// history: King Roan's is the one that comes back, fighting Valmar's monsters in Cyrum Kingdom after Valmar's Moon
// (0x8DCC, "Fought Valmar Young"; from the GameFAQs walkthroughs). Neither shows in between.
export const storyProgress = (view: DataView) => view.getUint16(0xebc, false)
// The story is that one counter: every value the map scripts set it to (story.json, 388 of them), with the rooms that
// set it (area, room) and the guide's description where it has one. storyPoint is the last one reached: `exact` when
// the save sits on it, as every real save does
export const STORY = storyTable.map(({ at, rooms, event }: { at: number; rooms: string[]; event?: string }) => ({
  at,
  rooms: rooms.map((key) => [Number.parseInt(key.slice(0, 2), 16), Number.parseInt(key.slice(2), 16)] as const),
  event,
}))
export const storyPoint = (progress: number) => {
  const point = STORY.findLast((p) => p.at <= progress)
  return point && { ...point, exact: point.at === progress }
}
const JOINS: Record<string, number> = {
  Ryudo: 0,
  Elena: 0x3200,
  Millenia: 0x3520,
  Roan: 0x35e8,
  Mareg: 0x3d54,
  Tio: 0x6338,
  'King Roan': 0x8dcc,
}
const ROAN_LEAVES = 0x62d4
// Who to show without spoilers: everyone who has joined by now, and only one Roan
export const metCharacters = (progress: number) =>
  CHARACTERS.filter((c) => progress >= JOINS[c] && !(c === 'Roan' && progress >= ROAN_LEAVES))
export const FIELDS: Field[] = [
  // The game's caps (from play): 7 digits of gold, 5 of each kind of coin. In the Power Up menu's order
  u32('Currency', 'Special Coins', 0x2c4, 99_999),
  u32('Currency', 'Magic Coins', 0x2c8, 99_999),
  u32('Currency', 'Gold', 0x2c0, 9_999_999),
  { ...u32('Metadata', 'Play Time', 0x290), frames: true },
  { group: 'Metadata', name: 'Hard Mode', offset: 0x2b6, type: 'u8', max: 1 },
  // Story progress (big endian), set through main.ts's list of the story points the scripts set
  { group: 'Location', name: 'Story', offset: 0xebc, type: 'u16', max: 0xffff, bigEndian: true, picker: 'story' },
  { group: 'Location', name: 'Area', offset: 0xeb9, type: 'u8', max: 0xff },
  { group: 'Location', name: 'Room', offset: 0xeb8, type: 'u8', max: 0xff },
  // Where the player stood when saving (Y is height); not moved with the room, which is what can leave you stuck.
  // ponytail: the range is a guess wide enough for every map seen (-2629 to 641)
  ...['X', 'Y', 'Z'].map(
    (axis, i): Field => ({ group: 'Location', name: axis, offset: 0x2e0 + 4 * i, type: 'f32', min: -1e6, max: 1e6 }),
  ),
  ...CHARACTERS.flatMap(character),
  ...items('Consumables', ITEM_MAX, [
    ['Miracle Elixir', 0xb2d],
    ["Hero's Elixir", 0xb2e],
    ['Mystic Potion', 0xb19],
    ['Golden Potion', 0xb4b],
    ['Indigo Potion', 0xb41],
    ['Panacea', 0xb30],
    ['Nut of Light', 0xb4a],
    ["Yomi's Elixir", 0xb2f],
    ['Magical Medicine', 0xb42],
  ]),
  ...extra('Consumables', [
    ['Scarlet Potion', 0xb1a],
    ['Healing Fruit', 0xb1b],
    ['Holy Wound Salve', 0xb1c],
    ['Wound Salve', 0xb1d],
    ['Medicinal Herb', 0xb1e],
    ['Potion of Azure', 0xb23],
    ['Healing Incense', 0xb24],
    ['Scroll of Alheal', 0xb25],
    ['Healing Herb', 0xb26],
    ['Purifying Herb', 0xb31],
    ['Poison Antidote', 0xb32],
    ['Paralysis Salve', 0xb33],
    ["Torte's Reedpipe", 0xb34],
    ['Eye Drops', 0xb35],
    ['Smelling Salts', 0xb36],
    ['Blessing Scroll', 0xb37],
    ['Move Blessing', 0xb38],
    ['Magic Blessing', 0xb39],
    ['Vaccine', 0xb3a],
    ['Grail Fruit', 0xb43],
    ['Lumir Flower', 0xb44],
    ['Baobab Fruit', 0xb4c],
    ['Butter Roll', 0xb4d],
    ['Blueberry', 0xb4e],
    ['Caterpillar Soup', 0xb55],
    ['Fresh Sandwich', 0xb56],
    ['Toad Oil', 0xb57],
    ['Calming Harp', 0xb5f],
    ['Mana Harp', 0xb60],
    ['Lion Harp', 0xb61],
    ['Golden Nut', 0xb7a],
    ['Golden Statue', 0xb7b],
    ['Hyper Mogay Bomb', 0xb7d],
    ['Super Mogay Bomb', 0xb7e],
    ['Mogay Bomb', 0xb7f],
    ['Meteor Scroll', 0xb80],
    ['Thor Stone', 0xb81],
    ['Red Bird Stone', 0xb82],
    ['Icefang Stone', 0xb83],
    ['Electrum Stone', 0xb84],
    ['Gale Stone', 0xb85],
    ['Flame Stone', 0xb86],
    ['Quake Stone', 0xb87],
    ['Fireball Scroll', 0xb88],
    ['Whirlwind Scroll', 0xb89],
    ['Serpentine', 0xb8a],
    ['Spiderweb', 0xb8b],
    ['Dynamite', 0xb8c],
    ['Red Goblin Toad', 0xb8d],
    ['Holy Ashes', 0xb8e],
    ['Insecticide Bomb', 0xb8f],
    ['Makibishi', 0xb90],
    ['Sandman Whiskers', 0xb91],
    ['Mushroom Cloud', 0xb92],
    ['Firebomb', 0xb93],
    ['Hand Grenade', 0xb94],
    ['Goblin Toadstool', 0xb95],
    ['Platinum Feather', 0xb96],
    ['Gold Feather', 0xb97],
    ['Silver Feather', 0xb98],
    ['Scattering Stone', 0xb99],
    ['Battle Manicure', 0xb9b],
    ['Face Paint', 0xb9c],
    ['Demon Ash', 0xb9d],
    ['Muscle Mushroom', 0xb9e],
    ['Guard Mushroom', 0xb9f],
    ['Speed Mushroom', 0xba0],
    ['Runner Mushroom', 0xba1],
    ['WOW! Scroll', 0xba2],
    ["Diggin' Scroll", 0xba3],
    ['Speedy Scroll', 0xba4],
    ['Runner Scroll', 0xba5],
    ['Myriad Power Nut', 0xba6],
    ['Patience Nut', 0xba7],
    ['Sympathy Nut', 0xba8],
    ['Swiftness Nut', 0xba9],
    ['Powerless Nut', 0xbaa],
    ['Weakness Nut', 0xbab],
    ['Exhaustion Nut', 0xbac],
    ['Slowpoke Nut', 0xbad],
    ['Kuko Berry', 0xbaf],
    ['Sleeping Harp', 0xbb0],
    ['Silence Lute', 0xbb1],
    ['Mermaid Harp', 0xbb2],
    ['Bone Harp', 0xbb3],
  ]),
  ...items('Weapons', ITEM_MAX, [
    ['Granasaber', 0xbe1],
    ['Holy Ghost Staff', 0xbff],
    ['Black Angel Bow', 0xc1d],
    ['Brave Dirk', 0xc3b],
    ['Soul Eater', 0xc3f],
    ['Phoenix Ring', 0xc59],
    ['Leo Rex Battleax', 0xc77],
  ]),
  ...extra('Weapons', [
    ['Thor Sword', 0xbe2],
    ['Icefang Sword', 0xbe3],
    ['Blazing Sword', 0xbe4],
    ['Holy Soul Blade', 0xbe5],
    ['Maken Valborg', 0xbe6],
    ['Silence Sword', 0xbe7],
    ['Silver Freeze', 0xbe8],
    ['Sword of Mikage', 0xbe9],
    ['Fine Broadsword', 0xbea],
    ['Claymore', 0xbeb],
    ['Ogre Slayer', 0xbec],
    ['Swordfish Sword', 0xbed],
    ['Shadowblade', 0xbee],
    ['Flamberge', 0xbef],
    ['Sword of Purity', 0xbf0],
    ['Samurai Blade', 0xbf1],
    ['Army Saber', 0xbf2],
    ['Shamshir', 0xbf3],
    ['Falx', 0xbf4],
    ['Geoblade', 0xbf5],
    ['Zero Broadsword', 0xbf6],
    ['Huge Flail', 0xc00],
    ['Guardian Staff', 0xc01],
    ['Decalogue Staff', 0xc02],
    ["Priest's Staff", 0xc03],
    ['Golden Flail', 0xc04],
    ['Silver Flail', 0xc05],
    ['Aromatic Root', 0xc06],
    ['Buster Flail', 0xc07],
    ['Lullaby Staff', 0xc08],
    ['Quarry Staff', 0xc09],
    ['Whirlwind Staff', 0xc0a],
    ['Blazing Staff', 0xc0b],
    ["Sister's Staff", 0xc0c],
    ["Oracle's Staff", 0xc0d],
    ['Battle Rod', 0xc0e],
    ['Flame Staff', 0xc0f],
    ['Iron Rod', 0xc10],
    ['Prayer Staff', 0xc11],
    ['Dragon Wand', 0xc12],
    ['Useless Staff', 0xc13],
    ['Exorcism Bow', 0xc1e],
    ['Dread Bow', 0xc1f],
    ['Arbalest', 0xc20],
    ['Flying Fish Bow', 0xc21],
    ['Burning Bow', 0xc22],
    ['Crossbow', 0xc23],
    ['Unstrung Bow', 0xc24],
    ['Dirk', 0xc3c],
    ['Gladius', 0xc3d],
    ['Sword Breaker', 0xc3e],
    ['Main Gauche', 0xc40],
    ['Warp Knife', 0xc41],
    ['Poisoned Knife', 0xc42],
    ['Flint Knife', 0xc43],
    ['Ice Pick', 0xc44],
    ["Hunter's Knife", 0xc45],
    ['Multiple Knife', 0xc46],
    ['Dull Knife', 0xc47],
    ['Demon Shuriken', 0xc5a],
    ['Wind Cutter', 0xc5b],
    ['Angel Circle', 0xc5c],
    ['Balor', 0xc5d],
    ['Binding Circle', 0xc5e],
    ['Bloody Saucer', 0xc5f],
    ['Discus', 0xc60],
    ['Double Moon', 0xc61],
    ['Moon Claw', 0xc62],
    ['Rusty Hoop', 0xc63],
    ['Rune Axe', 0xc78],
    ['Tundra Battleax', 0xc79],
    ['Inferno Battleax', 0xc7a],
    ['Bardiche', 0xc7b],
    ['Earthen Axe', 0xc7c],
    ['Halberd', 0xc7d],
    ['Dragonfly Slayer', 0xc7e],
    ['Dragonslayer Axe', 0xc7f],
    ['Hammer Axe', 0xc80],
    ['Battleax', 0xc81],
    ['Powerless Axe', 0xc82],
  ]),
  ...items('Armor', ITEM_MAX, [
    ['Holy Sword Armor', 0xca9],
    ["Hero's Cuirass", 0xcbd],
    ['Valkyrie Dress', 0xcc7],
    ["Priestess' Robe", 0xcd1],
    ['Sun Robe', 0xcdb],
  ]),
  ...extra('Armor', [
    ['Moonstone Armor', 0xcaa],
    ['Paladin Armor', 0xcab],
    ['Halo Armor', 0xcac],
    ['Dragonscale Mail', 0xcad],
    ['Warrior Mail', 0xcae],
    ['BlackQuartz Mail', 0xcaf],
    ['Swordfish Armor', 0xcb0],
    ['Plate Mail', 0xcb1],
    ['Shoulder Guards', 0xcb2],
    ['Reflect Mail', 0xcbe],
    ['Aura Armor', 0xcbf],
    ['Dark Armor', 0xcc0],
    ['Flame Armor', 0xcc1],
    ['Earthen Cuirass', 0xcc2],
    ['Ancient Cuirass', 0xcc3],
    ['Shell Armor', 0xcc4],
    ['Chain Mail', 0xcc5],
    ['Leather Armor', 0xcc6],
    ["Tenma's Dress", 0xcc8],
    ['Resist Dress', 0xcc9],
    ["Sylph's Robe", 0xcca],
    ['Red Fur Coat', 0xccb],
    ['Mithril Dress', 0xccc],
    ['Flare Dress', 0xccd],
    ['Crimson Bolero', 0xcce],
    ['Tight Dress', 0xccf],
    ["Angel's Robe", 0xcd2],
    ['Imperial Garb', 0xcd3],
    ["Priest's Robe", 0xcd4],
    ['Purple Robe', 0xcd5],
    ["Sister's Robe", 0xcd6],
    ["Pixie's Robe", 0xcd7],
    ['Guardian Robe', 0xcd8],
    ['Holy Clothes', 0xcdc],
    ['Ninja Clothes', 0xcdd],
    ['Dragon Vest', 0xcde],
    ['Ancient Suit', 0xcdf],
    ['Lion Field Garb', 0xce0],
    ['Illusion Clothes', 0xce1],
    ['Quilted Silk', 0xce2],
    ['Adventure Suit', 0xce3],
    ['Leather Jacket', 0xce4],
    ['Cuir Bouilli', 0xce5],
  ]),
  ...items('Headgear', ITEM_MAX, [
    ['God of War Helm', 0xcef],
    ['Holy Crown', 0xd03],
    ['Illusion Bandana', 0xd17],
    ["Sage's Hat", 0xd2b],
    ['Starlight Tiara', 0xd05],
  ]),
  ...extra('Headgear', [
    ['Reflect Helm', 0xcf0],
    ['Paladin Helmet', 0xcf1],
    ['Adamantine Helm', 0xcf2],
    ['Charisma Helm', 0xcf3],
    ['Dragon Bone Helm', 0xcf4],
    ['Battle Helm', 0xcf5],
    ['BlackQuartz Helm', 0xcf6],
    ['Ogre Helm', 0xcf7],
    ['Swordfish Helmet', 0xcf8],
    ['Iron Helm', 0xcf9],
    ['Stone Head', 0xcfa],
    ['Loving Ribbon', 0xd04],
    ['Moonlight Tiara', 0xd06],
    ['Fairy Ribbon', 0xd07],
    ['Azure Barrette', 0xd08],
    ['Lightning Tiara', 0xd09],
    ['Magnolia Bandana', 0xd0a],
    ['Ruby Barrette', 0xd0b],
    ['Silk Hair Band', 0xd0c],
    ['Red Hair Ribbon', 0xd0d],
    ["Man's Headband", 0xd18],
    ['Flame Bandana', 0xd19],
    ['Mercury Bandana', 0xd1a],
    ['Black Band', 0xd1b],
    ['Bravery Bandana', 0xd1c],
    ['Hide Turban', 0xd1d],
    ['Iron Bandana', 0xd1e],
    ['Leather Bandana', 0xd1f],
    ['Bandana', 0xd20],
    ['Hair Band', 0xd21],
    ["Priest's Hat", 0xd2c],
    ['Phoenix Hat', 0xd2d],
    ["Wizard's Hat", 0xd2e],
    ["Sister's Hat", 0xd2f],
    ['Feathered Hat', 0xd30],
    ['Guardian Hat', 0xd31],
    ["Traveler's Hat", 0xd32],
    ['Climbing Hat', 0xd33],
  ]),
  ...items('Footwear', ITEM_MAX, [
    ['Lion Boots', 0xd3f],
    ['Glass Slippers', 0xd53],
    ['Ogre Shoes', 0xd5d],
    ['Mach Boots', 0xd45],
    ['Rainbow Hi-Heels', 0xd57],
    ['Shadow Shoes', 0xd5e],
  ]),
  ...extra('Footwear', [
    ["Elf King's Boots", 0xd40],
    ['Royal Boots', 0xd41],
    ['Wolf Boots', 0xd42],
    ['Battle Boots', 0xd43],
    ['Warrior Leggings', 0xd44],
    ['Heavy Boots', 0xd46],
    ['Wing Boots', 0xd47],
    ["Hunter's Boots", 0xd48],
    ['Leather Leggings', 0xd49],
    ['Queen Heels', 0xd54],
    ['Red Shoes', 0xd55],
    ['Goddess Hi-Heels', 0xd56],
    ['Magic Hi-Heels', 0xd58],
    ['Hi-Heels', 0xd59],
    ['Charming Heels', 0xd5a],
    ['Warp Shoes', 0xd5f],
    ["Man's Iron Clogs", 0xd60],
    ['Flame Shoes', 0xd61],
    ['Odd Wooden Clogs', 0xd62],
    ["Giant's Shoes", 0xd63],
    ['Dash Shoes', 0xd64],
    ['Climbing Boots', 0xd65],
    ["Children's Shoes", 0xd66],
    ['Crampons', 0xd67],
    ['Pumps', 0xd68],
  ]),
  ...items('Accessories', ITEM_MAX, [
    ['Demon Necklace', 0xd7c],
    ['Energy Charm', 0xd7e],
    ['Soul of Asura', 0xd80],
    ['Dragon Scales', 0xd88],
    ['Meteor Earring', 0xd8c],
    ['Jet-Black Cape', 0xd98],
    ["King's Pride", 0xd84],
    ['Mana Crystals', 0xd7b],
    ["Angel's Ring", 0xd82],
    ['Mystic Veil', 0xdad],
    ["Heracles' Belt", 0xdc1],
    ["Shogun's Brace", 0xdc5],
    ['Sonic Belt', 0xdca],
    ["Demon's Tears", 0xd81],
    ['Revival Gem', 0xd91],
    ['Mana Insignia', 0xd7d],
    ['Divine Talisman', 0xd7f],
    ['Moebius Ring', 0xdce],
    ['Anklet', 0xdcd],
  ]),
  ...extra('Accessories', [
    ['Relief Tag', 0xd83],
    ['Black Belt', 0xd85],
    ['Energy Ring', 0xd86],
    ['Rage Ring', 0xd87],
    ['Dark Ring', 0xd89],
    ['Forbear Necklace', 0xd8a],
    ['Rune Necklace', 0xd8b],
    ['Mirage Earring', 0xd8d],
    ['Reflection Ring', 0xd8e],
    ['Heavy Stone', 0xd8f],
    ['Healing Ring', 0xd90],
    ['Bonds of Trust', 0xd92],
    ['Kojin Charm', 0xd99],
    ['Salamander Tail', 0xd9a],
    ['Fire Pendant', 0xd9b],
    ['North Wind Cape', 0xd9c],
    ['Crystal Brooch', 0xd9d],
    ['Thunder Ring', 0xd9e],
    ['Arctic Cape', 0xd9f],
    ['Fire Charm', 0xda0],
    ['Wind Charm', 0xda1],
    ['Earth Charm', 0xda2],
    ['Lightning Charm', 0xda3],
    ['Blizzard Charm', 0xda4],
    ['Ring of Guarding', 0xdae],
    ['Mars Talisman', 0xdaf],
    ['Coral Necklace', 0xdb0],
    ['Talisman', 0xdb1],
    ['Crescent Jade', 0xdb2],
    ['Raincoat', 0xdb3],
    ['Snake Earrings', 0xdb4],
    ['Poison Charm', 0xdb5],
    ['Sleep Charm', 0xdb6],
    ['Confusion Charm', 0xdb7],
    ['Paralysis Charm', 0xdb8],
    ['Move Block Charm', 0xdb9],
    ['MagicBlock Charm', 0xdba],
    ['Plague Charm', 0xdbb],
    ["Titan's Ring", 0xdc2],
    ["Hercules' Brace", 0xdc3],
    ['Jade Charm', 0xdc4],
    ['Magical Brace', 0xdc6],
    ['Gauntlet', 0xdc7],
    ['Silver Bracelet', 0xdc8],
    ['Leather Brace', 0xdc9],
    ['Hurricane Belt', 0xdcb],
    ['Godspeed ring', 0xdcc],
    ['Pretty Necklace', 0xdcf],
    ['Pretty Bracelet', 0xdd0],
    ['Pretty Ring', 0xdd1],
    ['Friends Necklace', 0xdd2],
  ]),
  ...items('Valuables', ITEM_MAX, [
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
  ...extra('Valuables', [
    ['Debug HP/MP/SC +', 0xab5],
    ['Debug Stats +', 0xab6],
    ["Roan's Medal", 0xabf],
    ['Poff Nut', 0xac0],
    ['Missanga', 0xac1],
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
  ...eggMagic,
  ...bookSkills,
]

// The one field of that group and name; a typo throws
export const field = (group: string, name: string): Field => {
  const found = FIELDS.find((f) => f.group === group && f.name === name)
  if (!found) throw new Error(`No field ${group} ${name}`)
  return found
}

export const NAME_OFFSET = 0x294
export const NAME_LENGTH = 0x20
// Past story progress (0xEBC, 2 bytes), the furthest anything the editor reads reaches. Real saves are 0x1200
export const MIN_SIZE = 0xebe
export const PC_SIZE = 9 * 512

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
    if (/^[\x20-\x7e]+$/.test(desc)) throw new Error(t('This is a save for "{desc}", not Grandia II', { desc }))
    throw new Error(t('Not a Dreamcast save file. Drop a Grandia II .VMS, .dci or VMU image (vmu_save_A1.bin)'))
  }
  if (bytes.length < DATA + MAGIC.length || ascii(bytes, DATA, MAGIC.length) !== MAGIC)
    throw new Error(t('This says it is Grandia II, but its game data is missing or in an unknown layout'))
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // A PC save's header doesn't say how long it is, but the game always writes 9 blocks (as the Dreamcast does). Any
  // other length is a damaged file, such as one with bytes pasted into it, where every offset after the paste is off
  if (isPc(view) && bytes.length !== PC_SIZE)
    throw new Error(
      t('This PC save is {size} bytes, not {expected}, so it looks damaged', { size: bytes.length, expected: PC_SIZE }),
    )
  const expected = isPc(view) ? MIN_SIZE : Math.max(usedLength(bytes), MIN_SIZE)
  if (bytes.length < expected)
    throw new Error(
      t('The save is cut short ({size} of {expected} bytes). Was the download incomplete?', {
        size: bytes.length,
        expected,
      }),
    )
  return view
}

// A float32 as the fewest digits that still round to it (-2617.0183, not -2617.018310546875), so it reads well and an
// untouched value writes back byte for byte
const shortestFloat = (v: number) => {
  for (let digits = 1; digits < 9; digits++) {
    const n = Number(v.toPrecision(digits))
    if (Math.fround(n) === v) return n
  }
  return v
}

export function read(view: DataView, f: Field) {
  if (f.type === 'u8') return view.getUint8(f.offset)
  if (f.type === 'u16') return view.getUint16(f.offset, !f.bigEndian)
  if (f.type === 'f32') return shortestFloat(view.getFloat32(f.offset, true))
  return view.getUint32(f.offset, true)
}

// The cap for a field: its in-game limit when gameLimits is on, else the hard one
export const limit = (f: Field, gameLimits: boolean) => (gameLimits ? (f.gameMax ?? f.max) : f.max)

// What equipped skills add to a stored maximum, by skill level 1-5 (skills.json's record numbers). Nothing else adds
// to one: no equipment's description does. The disc's skill records (XLS_DATA entry 6) give each a base, Life Up 50
// and the others 10, and a last field, 200 for Life Up and 100 for the rest: Life Up doubles a level (50 to 800, and
// save-history #25 agrees: Elena, Lv 4, 517 + 400), the others add their base (10 to 50, the in-game "+10 to +50";
// checked in game at levels 2 and 3: the status screen showed Max MP and SP plus 20 and 30)
export const SKILL_BONUS = {
  HP: { skill: 1, by: [50, 100, 200, 400, 800] },
  MP: { skill: 2, by: [10, 20, 30, 40, 50] },
  SP: { skill: 3, by: [10, 20, 30, 40, 50] },
} as const
// A character's HP, MP or SP when full, as an inn leaves it: the stored maximum plus the equipped skills that raise it
// (each counts, two Life Ups stack), within the game's cap. Only the first Skill Slots slots count, as in the game.
// get(group, name) is a field's value: the page's inputs (with edits) or a save's (read)
export function fullStat(get: (group: string, name: string) => number, who: string, stat: keyof typeof SKILL_BONUS) {
  const { skill, by } = SKILL_BONUS[stat]
  let full = get(who, `Max ${stat}`)
  for (let j = 0; j < Math.min(get(who, 'Skill Slots'), 6); j++) {
    const book = BOOKS[get(who, `Skill ${j + 1} Book`) - BOOK_RECORD]
    const k = get(who, `Skill ${j + 1}`) + 1
    // A damaged save can hold any skill number, and a box being typed in none
    if (!book || !(k >= 1 && k <= 6) || get('Skill Books', `${book} ${k}`) !== skill) continue
    full += by[get('Skill Books', `${book} ${k} Level`) - 1] ?? 0
  }
  const cap = field(who, stat).gameMax ?? full
  return Math.min(full, cap)
}

export function write(view: DataView, f: Field, value: number, gameLimits = true) {
  const whole = f.type !== 'f32'
  if (
    !Number.isFinite(value) ||
    (whole && !Number.isInteger(value)) ||
    value < (f.min ?? 0) ||
    value > limit(f, gameLimits)
  )
    throw new RangeError(t('{group} {name}: {value} out of range', { group: t(f.group), name: t(f.name), value }))
  if (f.type === 'u8') view.setUint8(f.offset, value)
  else if (f.type === 'f32') view.setFloat32(f.offset, value, true)
  else if (f.type === 'u16') view.setUint16(f.offset, value, !f.bigEndian)
  else view.setUint32(f.offset, value, true)
}

export function readName(view: DataView) {
  const bytes = new Uint8Array(view.buffer, view.byteOffset + NAME_OFFSET, NAME_LENGTH)
  const end = bytes.indexOf(0)
  return String.fromCharCode(...bytes.subarray(0, end === -1 ? NAME_LENGTH : end))
}

// Printable ASCII only, truncated to fit, null padded. Also rewrites the header's description to match, as the game does
export function writeName(view: DataView, name: string) {
  if (!/^[\x20-\x7e]*$/.test(name)) throw new RangeError(t('Save point name must be plain ASCII'))
  for (let i = 0; i < NAME_LENGTH; i++) view.setUint8(NAME_OFFSET + i, i < name.length ? name.charCodeAt(i) : 0)
  // ponytail: PC header left as is (its description sits at 0x12 and 0x70); rewrite it too if the PC menu shows it
  if (isPc(view)) return
  const desc = `GRANDIA2 ${name}`.slice(0, 32).padEnd(32, ' ')
  for (let i = 0; i < 32; i++) view.setUint8(LONG_DESC + i, desc.charCodeAt(i))
}

// Another save's game data under this one's header (a Dreamcast save keeps its icon): a PC save, or one from another
// card, taking this save's place. The header's description follows the new save point name and the CRC is redone
export function replaceData(target: Uint8Array, source: Uint8Array): Uint8Array<ArrayBuffer> {
  load(source)
  const out = target.slice()
  const view = load(out)
  if (source.length !== out.length)
    throw new Error(t('That save is {size} bytes, this one {expected}', { size: source.length, expected: out.length }))
  out.set(source.subarray(DATA), DATA)
  writeName(view, readName(view))
  updateCrc(view)
  return out
}

// Play time counts 30 frames a second (a PC save the load screen shows as 18:52:05 holds 2037750)
// 2901870 frames -> "26:52:09"
export function formatFrames(frames: number) {
  const s = Math.floor(frames / 30)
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
