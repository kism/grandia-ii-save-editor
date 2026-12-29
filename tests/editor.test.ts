import { beforeEach, describe, expect, it } from 'vitest'
import * as editor from '../src/editor'
import { type Pickup, PLACES, progress } from '../src/pickups'
import { FIELDS, field, fullStat, ITEM_SAVE, itemByRecord, levelStats, read, write } from '../src/save'
import { addFile } from '../src/vmu'
import { dci, emptyVmu, vms } from './fixture'

const at = (group: string, name: string) => editor.index(group, name)
const get = (group: string, name: string) => editor.values[at(group, name)].value
const type = (group: string, name: string, value: string | number) => editor.edit(at(group, name), String(value))
const open = (bytes = vms(), options = {}) => editor.openBytes(bytes, 'GRANDIA2_000.VMS', options)
const ryudo = (name: string) => get('Ryudo', name)

beforeEach(() => {
  editor.setDangerous(false)
  editor.showEverything.value = false
  open()
})

it('packs an unedited save as it was, whatever the container', () => {
  expect(editor.pack()).toEqual(vms())
  expect(editor.pending.value).toBe(false)
  open(dci(vms()))
  expect(editor.pack()).toEqual(dci(vms()))
})

it('knows what changed, and what is not downloaded yet', () => {
  type('Currency', 'Gold', 5)
  editor.rename('HERE')
  expect(editor.changed.value).toEqual([at('Currency', 'Gold')])
  expect(editor.nameChanged.value && editor.unsaved.value).toBe(true)
  const view = new DataView(editor.pack().buffer)
  expect(read(view, field('Currency', 'Gold'))).toBe(5)
  editor.downloaded()
  expect([editor.pending.value, editor.unsaved.value]).toEqual([true, false])
  type('Currency', 'Gold', get('Currency', 'Gold'))
  expect(editor.unsaved.value).toBe(true)
  editor.savedOver()
  expect([editor.pending.value, editor.unsaved.value]).toEqual([false, false])
})

it('refuses to pack a half-typed or too large number', () => {
  type('Currency', 'Gold', '')
  expect(() => editor.pack()).toThrow('out of range')
  type('Currency', 'Gold', 10_000_000)
  expect(() => editor.pack()).toThrow('out of range')
  editor.setGameRules(false)
  expect(() => editor.pack()).not.toThrow()
})

describe('levels', () => {
  it('moves EXP, slots and stats with the level, and back', () => {
    type('Ryudo', 'Level', 30)
    expect(ryudo('Skill Slots')).toBe('4')
    expect(ryudo('Max HP')).toBe(String(levelStats(0, 30)[0]))
    expect(editor.problem(at('Ryudo', 'EXP'))).toBe('')
    type('Ryudo', 'EXP', 0)
    expect(ryudo('Level')).toBe('1')
    expect(ryudo('Max HP')).toBe(String(levelStats(0, 1)[0]))
  })

  it('keeps what a stat has beyond its level, passing through a lower one', () => {
    const base = levelStats(0, 1)[0]
    type('Ryudo', 'Max HP', base + 25)
    for (const level of ['', 9, 99, 3, 30]) type('Ryudo', 'Level', level)
    expect(ryudo('Max HP')).toBe(String(levelStats(0, 30)[0] + 25))
  })

  it('says when EXP and slots do not fit, only with Game rules', () => {
    open(vms((view) => write(view, field('Ryudo', 'Level'), 20)))
    expect(editor.problem(at('Ryudo', 'EXP'))).toMatch(/^Doesn't fit level 20/)
    expect(editor.problem(at('Ryudo', 'Skill Slots'))).toBe('Level 20 has 3 skill slots')
    expect(editor.readOnly(at('Ryudo', 'Skill Slots'))).toBe(false)
    editor.setGameRules(false)
    expect(editor.problem(at('Ryudo', 'EXP'))).toBe('')
    type('Ryudo', 'Level', 50)
    expect(ryudo('Skill Slots')).toBe('1')
  })
})

it('Recover fills HP, MP and SP, with what equipped skills add', () => {
  type('Ryudo', 'Max HP', 300)
  expect(editor.canRecover('Ryudo')).toBe(true)
  editor.recover('Ryudo')
  expect(ryudo('HP')).toBe(String(fullStat((g, n) => editor.num(at(g, n)), 'Ryudo', 'HP')))
  expect(editor.canRecover('Ryudo')).toBe(false)
})

it('Max! goes to the game limits, leaving equipment and empty slots alone', () => {
  editor.max('Ryudo')
  expect([ryudo('Level'), ryudo('Skill Slots')]).toEqual(['99', '6'])
  FIELDS.forEach((f, i) => {
    if (f.group === 'Ryudo' && (f.slot || f.picker === 'equipped'))
      expect(editor.values[i].value, f.name).toBe(editor.loaded[i].value)
  })
  expect(() => editor.pack()).not.toThrow()
  expect([editor.hasMax('Currency'), editor.hasMax('Consumables')]).toEqual([true, false])
  editor.reset('Ryudo')
  expect(editor.changed.value).toEqual([])
})

it('moves an egg between its slot and the items', () => {
  const egg = field('Eggs', 'Holy Egg')
  const record = egg.offset - 0xab4
  type('Eggs', 'Holy Egg', 1)
  editor.equip(at('Ryudo', 'Mana Egg'), record)
  expect([get('Eggs', 'Holy Egg'), editor.eggHeld(egg)]).toEqual(['0', true])
  editor.equip(at('Ryudo', 'Mana Egg'), 0)
  expect([get('Eggs', 'Holy Egg'), editor.eggHeld(egg)]).toEqual(['1', false])
})

it('Optimise puts on the best gear owned, and moves the counts', () => {
  const record = (group: string, item: string) => field(group, item).offset - ITEM_SAVE
  const wear = (slot: string, group: string, item: string) => editor.equip(at('Ryudo', slot), record(group, item))
  const on = (slot: string) => itemByRecord(Number(ryudo(slot)))?.name
  for (const f of FIELDS)
    if (['Weapons', 'Armor', 'Headgear', 'Footwear', 'Accessories'].includes(f.group)) type(f.group, f.name, 0)
  wear('Weapon', 'Weapons', 'Falx')
  wear('Headgear', 'Headgear', 'Iron Helm')
  wear('Accessory', 'Accessories', 'Leather Brace')
  type('Weapons', 'Claymore', 2)
  type('Weapons', 'Holy Ghost Staff', 1) // Elena's
  type('Headgear', 'Bandana', 1) // worse
  type('Footwear', 'Ogre Shoes', 1) // +50 MOV, but less DEF
  type('Footwear', "Elf King's Boots", 1) // as much DEF, less MOV
  type('Footwear', 'Lion Boots', 1)
  type('Accessories', "Shogun's Brace", 1)
  const [armor, egg] = [ryudo('Armor'), ryudo('Mana Egg')]
  editor.setGameRules(false)
  expect(editor.canOptimise('Ryudo')).toBe(true)
  editor.optimise('Ryudo')
  expect(editor.canOptimise('Ryudo')).toBe(false)
  expect(['Weapon', 'Headgear', 'Footwear', 'Accessory'].map(on)).toEqual([
    'Claymore',
    'Iron Helm',
    'Lion Boots',
    'Leather Brace',
  ])
  // Nothing owned to put there
  expect([ryudo('Armor'), ryudo('Mana Egg')]).toEqual([armor, egg])
  expect([get('Weapons', 'Claymore'), get('Weapons', 'Falx'), get('Footwear', 'Lion Boots')]).toEqual(['1', '1', '0'])
  const before = editor.values.map((v) => v.value)
  editor.optimise('Ryudo')
  expect(editor.values.map((v) => v.value)).toEqual(before)
  // An empty accessory slot takes the highest total: 2 of each of four beats +5
  editor.equip(at('Ryudo', 'Accessory'), 0)
  type('Accessories', "Shogun's Brace", 0)
  type('Accessories', 'Demon Necklace', 1) // an effect only
  type('Accessories', "Hercules' Brace", 1)
  type('Accessories', 'Moebius Ring', 1)
  expect(editor.canOptimise('Ryudo')).toBe(true)
  editor.optimise('Ryudo')
  expect([on('Accessory'), get('Accessories', 'Moebius Ring')]).toEqual(['Moebius Ring', '0'])
  expect(editor.canOptimise('Ryudo')).toBe(false)
})

it('resetting the area or the room puts both back, and the player with them', () => {
  for (const name of ['Area', 'Room']) {
    editor.moveTo(0xa4, 0xf4)
    editor.resetField(at('Location', name))
    expect([editor.pending.value, editor.name.value], name).toEqual([false, 'CARBO INN'])
  }
})

it('moving takes the name and position along, and unticking dangerous edits puts it all back', () => {
  editor.setDangerous(true)
  editor.moveTo(0x20, 0x00)
  expect(editor.name.value).toBe('CARBO VILLAGE')
  expect(editor.changed.value).toContain(at('Location', 'Z'))
  type('Location', 'Room', 0xff)
  expect(editor.problem(at('Location', 'Room'))).toBe('The game has no such room in this area')
  editor.setGameRules(false)
  editor.setDangerous(false)
  expect([editor.pending.value, editor.gameRules.value, editor.name.value]).toEqual([false, true, 'CARBO INN'])
  // A name of one's own stays
  editor.rename('MINE')
  editor.moveTo(0x20, 0x00)
  expect(editor.name.value).toBe('MINE')
})

it('shows no save after a file that is not one, or a VMU image until one is picked', () => {
  type('Currency', 'Gold', 5)
  expect(() => open(new Uint8Array(10))).toThrow()
  expect(editor.save.value).toBeUndefined()
  const card = emptyVmu()
  addFile(card, 'GRANDIA2_000', vms())
  expect(open(card)).toBe(false)
  expect([editor.original.value?.picking, editor.pending.value]).toEqual([true, false])
  expect(open(card, { pick: 'GRANDIA2_000' })).toBe(true)
  expect(editor.pack()).toEqual(card)
})

describe('pickups', () => {
  const all = PLACES.flatMap((p) => p.pickups)
  const holding = (name: string) => all.find((p) => p.items.some((n) => itemByRecord(n)?.name === name)) as Pickup
  const chest = PLACES[0].pickups[3] // Wound Salve, Hand Grenade and Yomi's Elixir
  const fields = (p: Pickup) => p.items.map((n) => FIELDS.findIndex((f) => f.offset === ITEM_SAVE + n))
  const counts = (p: Pickup) => fields(p).map((i) => editor.values[i].value)

  it('adds all a chest holds, and takes it out again', () => {
    expect(counts(chest)).toEqual(['0', '0', '0'])
    editor.pickUp([chest])
    expect(counts(chest)).toEqual(['1', '1', '1'])
    expect([editor.collected(chest), editor.edits.value, editor.unsaved.value]).toEqual([true, 4, true])
    // Again does nothing
    editor.pickUp([chest])
    expect(counts(chest)).toEqual(['1', '1', '1'])
    editor.putBack(chest)
    expect(counts(chest)).toEqual(['0', '0', '0'])
    expect([editor.collected(chest), editor.pending.value, editor.unsaved.value]).toEqual([false, false, false])
  })

  it('stops at the limits, and takes back only what it added', () => {
    const [first, second] = fields(chest)
    editor.edit(first, '99')
    editor.pickUp([chest])
    expect(counts(chest)).toEqual(['99', '1', '1'])
    // Used since, by hand
    editor.edit(second, '0')
    editor.putBack(chest)
    expect(counts(chest)).toEqual(['99', '0', '0'])

    const gold = all.find((p) => p.gold) as Pickup
    type('Currency', 'Gold', 9_999_998)
    editor.pickUp([gold])
    expect(get('Currency', 'Gold')).toBe('9999999')
    editor.putBack(gold)
    expect(get('Currency', 'Gold')).toBe('9999998')
  })

  it("doesn't add an egg someone has equipped", () => {
    const egg = holding('Fairy Egg')
    editor.equip(at('Elena', 'Mana Egg'), egg.items[0])
    editor.pickUp([egg])
    expect(counts(egg)).toEqual(['0'])
    expect([editor.collected(egg), editor.invalid.value.slice(1)]).toEqual([true, []])
  })

  it('picks up everything within the limits', () => {
    editor.pickUp(all)
    expect(editor.picked.value.size).toBe(375)
    // The first is the save's name
    expect(editor.invalid.value.slice(1)).toEqual([])
    editor.reset()
    expect(editor.pending.value).toBe(false)
    expect(editor.pack()).toEqual(vms())
  })

  it('saves the flag and the counts, and nothing else', () => {
    const before = editor.pack()
    editor.pickUp([chest])
    const after = editor.pack()
    const differ = [...after.keys()].filter((n) => after[n] !== before[n])
    // The header's checksum is two bytes, either of which may happen to stay the same
    expect(differ.filter((n) => n !== 0x46 && n !== 0x47)).toEqual(
      [...chest.items.map((n) => ITEM_SAVE + n), chest.offset].sort((a, b) => a - b),
    )
    expect(after[chest.offset] ^ before[chest.offset]).toBe(chest.mask)
    const view = new DataView(before.buffer)
    expect(progress(view, [chest]).collected[0]).toBe(chest.mask)
    expect(view.getUint8(chest.offset)).toBe(0)

    // Saved over the file, it's as if loaded so: Reset all leaves it
    editor.savedOver()
    editor.reset()
    expect([editor.collected(chest), editor.pending.value]).toEqual([true, false])
    expect(editor.pack()).toEqual(after)
    open()
    expect(editor.collected(chest)).toBe(false)
  })
})
