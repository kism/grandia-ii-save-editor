// What a save has collected of the chests and items lying about: flags.json's pickups (375, one bit each, from
// Cofeiini's Steam guide), by place in story order. Gifts and shop items aren't in it. No DOM, so Vitest covers it
import flags from './flags.json' with { type: 'json' }
import roomNames from './room-names.json' with { type: 'json' }
import { field, formatFrames, ITEMS, type Item, read, readName, roomName } from './save.ts'

// The guide writes "BlackQuartz Helm" and "INOR MOUNTAINS 1" its own way: matched by letters and digits only
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const itemNamed = new Map(Object.values(ITEMS).map((i) => [plain(i.name), i]))
const roomNamed = new Map(Object.values(roomNames).map((r) => [plain(r), r]))

// What it is: an item, an amount of gold, or neither for a chest the guide doesn't say the contents of
export type Pickup = { offset: number; mask: number; item?: Item; gold?: number }
// room: the game's name for it. later: the rooms the guide lists again for a later visit, with other pickups
export type Place = { room: string; later: boolean; pickups: Pickup[] }

export const PLACES: Place[] = [
  ...Map.groupBy(
    flags.filter((f) => f.kind === 'pickup'),
    (f) => /\((.*)\)$/.exec(f.name)?.[1] ?? '',
  ),
].map(([where, found]) => {
  const [room, later] = where.split(' - ')
  return {
    room: roomNamed.get(plain(room)) ?? room,
    later: !!later,
    pickups: found.map(({ offset, mask, name }) => {
      const what = name.slice(0, name.lastIndexOf(` (${where})`))
      const gold = /^([\d ]+) Gold$/.exec(what)?.[1].replaceAll(' ', '')
      return { offset, mask, item: itemNamed.get(plain(what)), gold: gold ? Number(gold) : undefined }
    }),
  }
})

export const taken = (view: DataView, { offset, mask }: Pickup) => (view.getUint8(offset) & mask) !== 0

// How many of PLACES the player has got to: up to the last with anything collected, or the one they are standing in
export const placesReached = (view: DataView) => {
  const here = roomName(read(view, field('Location', 'Area')), read(view, field('Location', 'Room')))
  return (
    Math.max(
      PLACES.findLastIndex((p) => p.pickups.some((x) => taken(view, x))),
      PLACES.findIndex((p) => p.room === here),
    ) + 1
  )
}

// What /maps shows of a save (viewer.ts): which it is, the room as in room-models.json, where the player is in it, and the
// flags' bytes from 0x1004 on
export const roomKey = (area: number, room: number) =>
  [area, room]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
// As far as the last pickup's bit, 1012
export const FLAG_BYTES = 128
export const progress = (view: DataView) => {
  const get = (group: string, name: string) => read(view, field(group, name))
  return {
    name: `${readName(view)}, ${formatFrames(get('Metadata', 'Play Time'))}`,
    room: roomKey(get('Location', 'Area'), get('Location', 'Room')),
    at: ['X', 'Y', 'Z'].map((axis) => get('Location', axis)),
    collected: Array.from({ length: FLAG_BYTES }, (_, i) => view.getUint8(0x1004 + i)),
  }
}
// turn and enemies are only the running game's: which way its camera looks, as camera.ts has it, and where they are
export type Progress = ReturnType<typeof progress> & { turn?: number; enemies?: number[][] }
