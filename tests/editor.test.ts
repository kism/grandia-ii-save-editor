import { beforeEach, describe, expect, it } from 'vitest'
import * as editor from '../src/editor'
import { FIELDS, field, fullStat, levelStats, read, write } from '../src/save'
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
