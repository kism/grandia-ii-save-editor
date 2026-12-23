import { expect, it } from 'vitest'
import { gaps, reminders } from '../scripts/reminders'
import { load } from '../src/save'
import { vms } from './fixture'

const at = (story: number, edit?: (v: DataView) => void) =>
  reminders(
    load(
      vms((v) => {
        v.setUint16(0xebc, story)
        edit?.(v)
      }),
    ),
  )

it('reminds of what can be missed for good only while it can still be had', () => {
  expect(at(20800)).toEqual([])
  expect(at(23700)).toEqual([])
  expect(at(25400)).toEqual([expect.stringContaining('Hemble')])
  expect(at(24400)).toEqual([expect.stringContaining('Hemble'), expect.stringContaining('Roan')])
  expect(at(25500)).toEqual([])
  expect(at(31600)).toEqual([expect.stringContaining('Book of War')])
  expect(at(31630)).toEqual([])
  expect(at(39000)).toHaveLength(2)
  expect(at(39100)).toEqual([])
})

it('stops once the save has the item, held or equipped', () => {
  // Book of War in the items, then in Ryudo's first skill slot
  expect(at(31600, (v) => v.setUint8(0xaed, 1))).toEqual([])
  expect(at(31600, (v) => v.setUint8(0x308 + 0x4d, 0xaed - 0xab4))).toEqual([])
  // Fairy Egg on Ryudo: just the last dungeon's left
  expect(at(39000, (v) => v.setUint16(0x352, 0xd79 - 0xab4, true))).toEqual([expect.stringContaining('last dungeon')])
})

it("names the party's empty slots only when something spare fits them", () => {
  const RYUDO = 0x308
  const ELENA = 0x374
  const gapsWith = (edit: (v: DataView) => void) =>
    gaps(
      load(
        vms((v) => {
          // Ryudo and Elena in the party, every gear and skill slot empty, nothing spare
          v.setUint8(0xfb4, 0xc0)
          for (const at of [RYUDO, ELENA]) for (let i = 0x40; i < 0x4c; i++) v.setUint8(at + i, 0)
          for (const at of [RYUDO, ELENA]) for (let i = 0x4d; i < 0x59; i++) v.setUint8(at + i, 0)
          for (let i = 0xab5; i < 0xdd2; i++) v.setUint8(i, 0)
          edit(v)
        }),
      ),
    )
  expect(gapsWith(() => {})).toEqual([])
  // A spare Fairy Egg, wanted by whoever has none
  expect(gapsWith((v) => v.setUint8(0xd79, 1))).toEqual(['Mana Egg slot empty: Ryudo, Elena. Spare: Fairy Egg'])
  expect(
    gapsWith((v) => {
      v.setUint8(0xd79, 1)
      v.setUint16(RYUDO + 0x4a, 1, true)
    }),
  ).toEqual(['Mana Egg slot empty: Elena. Spare: Fairy Egg'])
  // The Adventure Book's first skill: not until learned, nor without the book, nor once someone has it
  const learn = (v: DataView) => v.setUint8(0x9d5, 1)
  const own = (v: DataView) => v.setUint8(0xae7, 1)
  expect(gapsWith(own)).toEqual([])
  expect(gapsWith(learn)).toEqual([])
  expect(gapsWith((v) => [own, learn].forEach((f) => void f(v)))).toEqual([
    expect.stringMatching(/^Skill slots empty: Ryudo 1, Elena 1\. Learned and free: \w/),
  ])
  expect(
    gapsWith((v) => {
      own(v)
      learn(v)
      v.setUint8(RYUDO + 0x4d, 0xae7 - 0xab4)
    }),
  ).toEqual([])
})
