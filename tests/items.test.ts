import { describe, expect, it } from 'vitest'
import items from '../src/items.json'
import { FIELDS } from '../src/save'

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

  it("has a menu icon on public/ui/items.png's 9 x 6 cells for every item", () => {
    for (const f of itemFields) expect(table[key(f.offset)].icon, f.name).toBeGreaterThan(0)
    for (const f of itemFields) expect(table[key(f.offset)].icon, f.name).toBeLessThan(9 * 6)
  })
})
