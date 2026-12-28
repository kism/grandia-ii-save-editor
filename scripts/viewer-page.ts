// /maps, the 3D viewer (maps.html, src/viewer.ts): its list of rooms, filled in as it's built
import { basename } from 'node:path'
import type { Plugin } from 'vite'
import models from '../src/room-models.json' with { type: 'json' }
import { AREAS, roomName } from '../src/save.ts'
import { esc } from './saves-page.tsx'

type RoomModel = {
  name?: string
  model: string
  exits: { to: string; at: number[] }[]
  pickups: { at: number[]; bit: number }[]
  save?: number[]
  compass?: ({ to?: string; name?: string; at: number[] } | null)[]
  north?: number
  wide?: boolean
  sky?: number
}
export const MODELS = models as Record<string, RoomModel>

// The world maps have names of their own, where the game just has WORLD MAP
const nameOf = (key: string) =>
  MODELS[key]?.name ?? roomName(Number.parseInt(key.slice(0, 2), 16), Number.parseInt(key.slice(2), 16)) ?? key

// In the order of their numbers, near enough the story's. Sorted, as an object puts the keys that are whole numbers
// (2000, not 2C00) before the rest
const KEYS = Object.keys(MODELS).sort()
// The Black Forest, and a town's copy for later scenes, have no area name: it's the one their rooms are named after, else
// their first room's, in the same case
const areaName = (key: string) => {
  const names = KEYS.filter((k) => k.startsWith(key.slice(0, 2))).map((k) =>
    nameOf(k)
      .replace(/,.*| \d+$/, '')
      .toLowerCase(),
  )
  return (
    AREAS[Number.parseInt(key.slice(0, 2), 16)] ??
    Object.values(AREAS).find((a) => names.includes(a.toLowerCase())) ??
    names[0].replace(/\b(?!of\b)[a-z]/g, (c) => c.toUpperCase())
  )
}

// By area. The same room at another point in the story is listed once if nothing differs,
// else numbered
export const roomList = () =>
  [...Map.groupBy(KEYS, areaName)].map(([area, keys]) => {
    const seen = new Set<string>()
    const names = new Map<string, number>()
    const rooms = keys.flatMap((key) => {
      const { model, exits, pickups, save } = MODELS[key]
      const name = /\w/.test(nameOf(key)) ? nameOf(key) : `Unnamed (${key})` // the game has one called ----
      const same = JSON.stringify([name, model, exits.map((e) => [nameOf(e.to), e.at]), pickups, save])
      if (seen.has(same)) return []
      seen.add(same)
      const n = (names.get(name) ?? 0) + 1
      names.set(name, n)
      return { key, name: n > 1 ? `${name} (${n})` : name }
    })
    return { area, rooms }
  })

export const fillViewer = (html: string) =>
  html.replace('<!--maps:rooms-->', () =>
    roomList()
      .map(
        ({ area, rooms }) => `<section><h2>${esc(area)}</h2><ul>
${rooms.map(({ key, name }) => `<li><a href="#${key}">${esc(name)}</a></li>`).join('\n')}
</ul></section>`,
      )
      .join('\n'),
  )

export const viewerPage = (): Plugin => ({
  name: 'viewer-page',
  transformIndexHtml: {
    order: 'post',
    handler: (html, { filename }) => (basename(filename) === 'maps.html' ? fillViewer(html) : undefined),
  },
})
