import { describe, expect, it } from 'vitest'
import items from '../src/items.json'
import {
  ABILITIES,
  abilityOptions,
  BOOK_RECORD,
  BOOKS,
  equipOptions,
  FIELDS,
  ITEM_SAVE,
  ITEMS,
  itemByRecord,
  SKILLS,
} from '../src/save'

// src/items.json is the game's item table, ripped from the disc by scripts/extract-assets.py
const table = items as Record<string, { name: string; description: string; type: number; icon: number }>
const ITEM_GROUPS = [
  'Consumables',
  'Weapons',
  'Armor',
  'Headgear',
  'Footwear',
  'Accessories',
  'Valuables',
  'Books',
  'Eggs',
]
const itemFields = FIELDS.filter((f) => ITEM_GROUPS.includes(f.group))
const key = (offset: number) => `0x${offset.toString(16)}`

// The type byte of each item record, per editor group. Consumables: 1 and 2 (likely battle and field use)
const TYPES: Record<string, number[]> = {
  Consumables: [1, 2],
  Valuables: [3, 10, 11, 13],
  Weapons: [4],
  Armor: [5],
  Headgear: [6],
  Footwear: [7],
  Accessories: [8],
  Eggs: [9],
  Books: [12],
}

describe('items, against the game disc', () => {
  it('has a field for every item in the game, and no other', () => {
    expect(itemFields.map((f) => key(f.offset)).sort()).toEqual(Object.keys(table).sort())
  })

  it("uses the game's names, apart from the two debug items", () => {
    for (const f of itemFields) if (f.offset > 0xab6) expect(f.name, key(f.offset)).toBe(table[key(f.offset)].name)
  })

  it('puts each item in the group its type says', () => {
    for (const f of itemFields) expect(TYPES[f.group], `${f.name} (${f.group})`).toContain(table[key(f.offset)].type)
  })

  it('says who can equip every piece of equipment, and equipOptions follows it', () => {
    for (const item of Object.values(ITEMS))
      if (item.type >= 4 && item.type <= 9) expect(item.equip, item.name).toBeGreaterThan(0)
    const record = (name: string) => Number(Object.entries(ITEMS).find(([, it]) => it.name === name)?.[0]) - ITEM_SAVE
    // Ryudo (character 0) swings swords; Elena's staff is hers, unless game limits are off
    expect(equipOptions(0, 4, true)).toContain(record('Granasaber'))
    expect(equipOptions(0, 4, true)).not.toContain(record('Holy Ghost Staff'))
    expect(equipOptions(0, 4, false)).toContain(record('Holy Ghost Staff'))
    // Dirk is King Roan's (character 6) alone; Mana Eggs fit anyone, in the egg slot only
    expect(equipOptions(6, 4, true)).toContain(record('Dirk'))
    expect(equipOptions(3, 4, true)).not.toContain(record('Dirk'))
    expect(equipOptions(3, 9, true)).toContain(record('Holy Egg'))
    expect(equipOptions(3, 8, false)).not.toContain(record('Holy Egg'))
  })

  it("offers each slot's own ability with game limits, and any of the kind without", () => {
    const names = (kind: 'moves' | 'magic' | 'skills', n: number, slots: number) =>
      Array.from({ length: slots }, (_, j) => abilityOptions(kind, n, j, true)[0]).map((a) =>
        a ? (kind === 'skills' ? SKILLS : ABILITIES)[a].name : 'None',
      )
    // Ryudo's moves, the Holy Egg's first spells and the Adventure Book, as the release guides list them
    expect(names('moves', 0, 6)).toEqual([
      'Tenseiken Slash',
      'Flying Tenseiken',
      'Purple Lightning',
      'Sky Dragon Slash',
      'None',
      'None',
    ])
    expect(names('magic', 0, 4)).toEqual(['Heal', 'Healer', 'Healer+', 'Alhealer'])
    expect(names('skills', 0, 6)).toEqual([
      'Life Up',
      'Strength',
      'Toughness',
      'Dash',
      'Skilled Item Use',
      "Pirate's Ring",
    ])
    // Without game limits: none, or any move, spell or skill
    expect(abilityOptions('moves', 0, 0, false)).toContain(94) // Lion's Roar, Mareg's
    expect(abilityOptions('magic', 0, 0, false)).toHaveLength(41)
    expect(abilityOptions('skills', 0, 0, false)).toHaveLength(33)
    expect(ABILITIES[1]).toEqual({ name: 'Burn!', description: 'Attack enemy with fireballs' })
  })

  it('names the skill books in the item table order, and the 32 skills', () => {
    expect(BOOKS.map((_, i) => itemByRecord(BOOK_RECORD + i)?.name)).toEqual(BOOKS)
    expect(SKILLS[1]).toEqual({ name: 'Life Up', description: '+50 to +800 Maximum HP' })
  })

  it("has a menu icon on public/ui/items.png's 9 x 6 cells for every item", () => {
    for (const f of itemFields) expect(table[key(f.offset)].icon, f.name).toBeGreaterThan(0)
    for (const f of itemFields) expect(table[key(f.offset)].icon, f.name).toBeLessThan(9 * 6)
  })
})
