import { expect, it } from 'vitest'
import { PLACES, placesReached, progress, taken } from '../src/pickups'
import roomNames from '../src/room-names.json'
import { roomName } from '../src/save'
import { vms } from './fixture'

const view = (edit?: (v: DataView) => void) => {
  const bytes = vms(edit)
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

it('names every pickup and place as the game does', () => {
  const all = PLACES.flatMap((p) => p.pickups)
  expect(all).toHaveLength(375)
  expect(new Set(all.map((p) => `${p.offset}:${p.mask}`)).size).toBe(375)
  // Only the guide's plain "Treasure Chest"s have neither
  expect(all.filter((p) => !p.item && !p.gold)).toHaveLength(23)
  const rooms = new Set(Object.values(roomNames))
  expect(PLACES.filter((p) => !rooms.has(p.room))).toEqual([])
})

it('counts places up to the last with something collected, or the one stood in', () => {
  expect(placesReached(view())).toBe(0) // Carbo Village has none
  const third = PLACES[2].pickups[0]
  const some = view((v) => v.setUint8(third.offset, third.mask))
  expect(taken(some, third)).toBe(true)
  expect(placesReached(some)).toBe(3)
  // In Garmia Tower, 1st Floor (0x28:0x11) with nothing picked up there yet
  const here = PLACES.findIndex((p) => p.room === roomName(0x28, 0x11))
  expect(
    placesReached(
      view((v) => {
        v.setUint8(0xeb9, 0x28)
        v.setUint8(0xeb8, 0x11)
      }),
    ),
  ).toBe(here + 1)
})

it("hands /maps what it shows of a save, by the rooms' keys", () => {
  const { name, room, at, collected } = progress(
    view((v) => {
      v.setUint32(0x290, 30 * 3661, true)
      v.setUint8(0xeb9, 0x2c)
      v.setUint8(0xeb8, 0)
      v.setFloat32(0x2e4, -12.5, true)
      v.setUint8(0x100a, 0x10)
    }),
  )
  expect([name, room, at]).toEqual(['CARBO INN, 1:01:01', '2C00', [0, -12.5, 0]])
  expect(collected.flatMap((byte, i) => (byte ? [[i, byte]] : []))).toEqual([[6, 0x10]])
})
