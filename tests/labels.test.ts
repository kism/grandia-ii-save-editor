import { expect, it } from 'vitest'
import font from '../public/ui/Grandia24.json' with { type: 'json' }
import { matrix, overview, project } from '../src/camera'
import { type Box, crosses, type Name, nearest, overlaps, placeNames, spotsFor, through } from '../src/labels'
import models from '../src/room-models.json' with { type: 'json' }
import { itemByRecord, roomName } from '../src/save'

type Room = {
  view: number[]
  exits: { to: string; at: number[] }[]
  pickups: { at: number[]; items?: number[]; gold?: number }[]
  save?: number[]
}
const width = (text: string) =>
  [...text].reduce((w, c) => w + ((font.glyphs as Record<string, number[]>)[c.codePointAt(0) ?? 0]?.[6] ?? 24), 8)
// As the browser wraps it, at the spaces
const wrap = (line: string, most: number) => {
  const out = ['']
  for (const word of line.split(' ')) {
    const longer = `${out[out.length - 1]} ${word}`.trim()
    if (width(longer) > most) out.push(word)
    else out[out.length - 1] = longer
  }
  return out
}
const nameOf = (key: string) => roomName(Number.parseInt(key.slice(0, 2), 16), Number.parseInt(key.slice(2), 16)) ?? key

// A room's names as the page has them on opening it, the nearest first
const namesIn = (
  { view: [x, y, z, reach, tilt], exits, pickups, save }: Room,
  w: number,
  h: number,
  windows: Box[],
) => {
  const most = w < 600 ? 140 : Number.POSITIVE_INFINITY // viewer.css
  const m = matrix(overview([x, y, z], reach, tilt), w / h)
  const all: [number[], string[]][] = [
    ...exits.map(({ to, at }) => [at, [`To ${nameOf(to)}`]] as [number[], string[]]),
    ...(save ? [[save, ['Save point']] as [number[], string[]]] : []),
    ...pickups.map(
      ({ at, items = [], gold }) =>
        [at, gold ? [`${gold} Gold`] : items.map((n) => itemByRecord(n)?.name ?? '')] as [number[], string[]],
    ),
  ]
  return all
    .flatMap(([at, whole]) => {
      const lines = whole.flatMap((line) => wrap(line, most))
      const on = project(m, at as [number, number, number])
      if (!on || on.x < 0 || on.x > 1 || on.y < 0 || on.y > 1) return []
      const [px, py] = [on.x * w, on.y * h]
      if (windows.some((b) => px > b.x && px < b.x + b.w && py > b.y && py < b.y + b.h)) return []
      const size = { w: Math.max(...lines.map(width)), h: 24 * lines.length + 4 }
      return { far: on.far, at: [px, py] as [number, number], ...size, spots: spotsFor(size.w, size.h) }
    })
    .sort((a, b) => a.far - b.far)
}

const boxes = (names: Name[], places: ReturnType<typeof placeNames>) =>
  names.flatMap(({ at }, i) => {
    const place = places[i]
    return place ? [{ at, box: place.box }] : []
  })

// The picture, and the windows over it, on a computer and on a phone
const SCREENS: [string, number, number, Box, number][] = [
  ['computer', 874, 720, { x: 388, y: 470, w: 480, h: 244 }, 0.99],
  ['phone', 360, 740, { x: 6, y: 540, w: 348, h: 194 }, 0.85],
]
for (const [screen, w, h, here, least] of SCREENS)
  it(`no name hides another, a marker or a line, in any room, on a ${screen}`, () => {
    let [shown, all] = [0, 0]
    for (const [key, room] of Object.entries(models as Record<string, Room>)) {
      const names = namesIn(room, w, h, [here])
      const placed = boxes(names, placeNames(names, w, h, [here]))
      shown += placed.length
      all += names.length
      placed.forEach(({ at, box }, i) => {
        const line: [typeof at, typeof at] = [at, nearest(box, at)]
        expect(box.x >= 0 && box.y >= 0 && box.x + box.w <= w && box.y + box.h <= h, key).toBe(true)
        expect(overlaps(box, here), key).toBe(false)
        for (const {
          at: [x, y],
        } of names)
          expect(overlaps(box, { x: x - 8, y: y - 8, w: 16, h: 16 }), key).toBe(false)
        placed.forEach((other, k) => {
          if (k === i) return
          expect(overlaps(box, other.box), key).toBe(false)
          expect(through(line, other.box), key).toBe(false)
          expect(crosses(line, [other.at, nearest(other.box, other.at)]), key).toBe(false)
        })
      })
    }
    // The rest wait for a closer look: rooms with a dozen spots or more, on a phone
    expect(shown / all).toBeGreaterThan(least)
  })

it('leaves a name where it is while the view moves a little, and brings it back once there is room', () => {
  const name = (x: number, last?: Name['last']): Name => ({
    at: [x, 200],
    w: 100,
    h: 28,
    spots: spotsFor(100, 28),
    last,
  })
  const [, pushed] = placeNames([name(200), name(230)], 500, 400, [])
  expect(pushed?.spot).not.toEqual(spotsFor(100, 28)[0])
  for (let x = 225; x < 236; x++)
    expect(placeNames([name(200), name(x, pushed?.spot)], 500, 400, [])[1]?.spot).toBe(pushed?.spot)
  const far = spotsFor(100, 28).find((s) => s.cost > 100)
  expect(placeNames([name(230, far)], 500, 400, [])[0]?.spot).toEqual(spotsFor(100, 28)[0])
})
