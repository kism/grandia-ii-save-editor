import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import {
  fillArea,
  fillIndex,
  labelSize,
  MAP_AREAS,
  MAPS,
  markersOf,
  nearest,
  overlaps,
  placeLabels,
} from '../scripts/maps-page'
import flags from '../src/flags.json' with { type: 'json' }
import roomNames from '../src/room-names.json' with { type: 'json' }

const names = roomNames as Record<string, string>
const rooms = Object.entries(MAPS)
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

it('has a picture for every room, and none to spare', () => {
  for (const [, { image }] of rooms) expect(existsSync(`public/room-maps/${image}.webp`), image).toBe(true)
  expect(readdirSync('public/room-maps')).toHaveLength(new Set(rooms.map(([, m]) => m.image)).size)
})

it('keeps every marker on its map, and leads only to named rooms', () => {
  for (const [key, { exits, pickups, save }] of rooms) {
    for (const [x, y] of [...exits, ...pickups].map((m) => m.at).concat(save ? [save] : [])) {
      expect(Math.min(x, y), key).toBeGreaterThanOrEqual(0)
      expect(Math.max(x, y), key).toBeLessThanOrEqual(100)
    }
    for (const { to } of exits) expect(names[to], `${key} to ${to}`).toBeDefined()
  }
})

it("marks all the guide's pickups, in the rooms it says", () => {
  const found = new Map(
    rooms.flatMap(([key, m]) => m.pickups.map(({ bit }) => [`${0x1004 + (bit >> 3)} ${0x80 >> (bit & 7)}`, key])),
  )
  const elsewhere = flags
    .filter((f) => f.kind === 'pickup')
    .filter(({ offset, mask, name }) => {
      const place = /\((.*?)(?: - .*)?\)$/.exec(name)?.[1] ?? ''
      return plain(names[found.get(`${offset} ${mask}`) ?? ''] ?? '') !== plain(place)
    })
  // The guide has these in the second part of the Rift; the game's script, in the third
  expect(elsewhere.map((f) => f.name)).toEqual([
    'Energy Ring (The Great Rift, 2)',
    'Serpentine (The Great Rift, 2)',
    '1 200 Gold (The Great Rift, 2)',
    '1 200 Gold (The Great Rift, 2)',
  ])
})

it('never lets a name overlap another, or a marker, on any map', () => {
  for (const [key, room] of rooms) {
    const markers = markersOf(room)
    const labels = placeLabels(
      markers.map((m) => ({ at: m.at, ...labelSize(m.lines) })),
      room.size[0],
      room.size[1],
    )
    expect(labels).toHaveLength(markers.length)
    labels.forEach((a, i) => {
      const on = labels.findIndex((b, k) => k > i && overlaps(a, b))
      expect(on, `${key}: ${markers[i].lines} on ${markers[on]?.lines}`).toBe(-1)
      for (const { at } of markers) {
        const [x, y] = nearest(a, at)
        expect(
          Math.max(Math.abs(x - at[0]), Math.abs(y - at[1])),
          `${key}: ${markers[i].lines}`,
        ).toBeGreaterThanOrEqual(10)
      }
    })
  }
})

it('fills in a page for each area, with every link leading somewhere', () => {
  const template = readFileSync('maps-area.html', 'utf8')
  const pages = new Map([
    ['/maps', fillIndex(readFileSync('maps.html', 'utf8'))],
    ...MAP_AREAS.map((area) => [`/maps/${area.slug}`, fillArea(template, area)] as const),
  ])
  expect(pages.size).toBe(MAP_AREAS.length + 1)
  const ids = new Map([...pages].map(([url, html]) => [url, [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1])]))
  expect([...ids.values()].flat().sort()).toEqual(Object.keys(MAPS).sort())
  for (const [url, html] of pages) {
    expect(html, url).not.toMatch(/%MAPS_|%AREA|<!--maps|undefined|Item \d/)
    for (const [, to, id] of html.matchAll(/<a href="(\/maps[^"#]*)?(?:#([^"]+))?"/g)) {
      expect([...pages.keys()], url).toContain(to ?? url)
      if (id) expect(ids.get(to ?? url), `${url} to ${id}`).toContain(id)
    }
  }
})

it('lists every page in the sitemap', () => {
  const listed = [...readFileSync('public/sitemap.xml', 'utf8').matchAll(/network\/maps\/([^<]+)</g)].map((m) => m[1])
  expect(listed).toEqual(MAP_AREAS.map((a) => a.slug))
})
