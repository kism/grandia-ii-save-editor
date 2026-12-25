// /maps: every room from above (public/room-maps/, drawn by extract-maps.py) with its exits, save point and pickups
// named on it. maps.html is the page, written by hand; this fills in the maps as it's built, so it needs no script
import { basename } from 'node:path'
import type { Plugin } from 'vite'
import font from '../public/ui/Grandia24.json' with { type: 'json' }
import maps from '../src/room-maps.json' with { type: 'json' }
import { AREAS, itemByRecord, roomName } from '../src/save.ts'
import { esc } from './saves-page.ts'

type Point = [number, number]
type Box = { x: number; y: number; w: number; h: number }
type Pickup = { at: number[]; bit: number; items?: number[]; gold?: number }
type RoomMap = {
  image: string
  size: number[]
  exits: { to: string; at: number[] }[]
  pickups: Pickup[]
  save?: number[]
}
export const MAPS = maps as Record<string, RoomMap>

const LINE = 24 // the font's size; maps-page.css sets the labels in it, with no line spacing
const PAD = 4 // and this around the words
const DOT = 10 // half a marker
const FAR = 480 // how far from its marker a label may go

const textWidth = (text: string) =>
  [...text].reduce((w, c) => w + ((font.glyphs as Record<string, number[]>)[c.codePointAt(0) ?? 0]?.[6] ?? LINE), 0)
export const labelSize = (lines: string[]) => ({
  w: Math.max(...lines.map(textWidth)) + 2 * PAD,
  h: lines.length * LINE + 2 * PAD,
})

export const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const has = (b: Box, [x, y]: Point) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h
const dotBox = ([x, y]: Point): Box => ({ x: x - DOT, y: y - DOT, w: 2 * DOT, h: 2 * DOT })

// Where a label's line back to its marker meets it
export const nearest = (b: Box, [x, y]: Point): Point => [
  Math.min(Math.max(x, b.x), b.x + b.w),
  Math.min(Math.max(y, b.y), b.y + b.h),
]
const along = ([ax, ay]: Point, [bx, by]: Point): Point[] => {
  const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 4)
  return Array.from({ length: n + 1 }, (_, i) => [ax + ((bx - ax) * i) / (n || 1), ay + ((by - ay) * i) / (n || 1)])
}

// Where each label goes, given the markers (in pixels) and the labels' sizes: the nearest place to its marker that's
// clear of the labels before it, of every marker and of the lines, preferring to stay on the map (w by h)
// ponytail: one at a time from the top, never moving one already placed; fine for the 20 or so a room has
export const placeLabels = (markers: { at: Point; w: number; h: number }[], w: number, h: number): Box[] => {
  const placed: Box[] = []
  const lines: Point[][] = []
  const dots = markers.map((m) => dotBox(m.at))
  const out: Box[] = []
  const order = markers.map((_, i) => i).sort((a, b) => markers[a].at[1] - markers[b].at[1])
  for (const i of order) {
    const { at, w: lw, h: lh } = markers[i]
    const options: { box: Box; cost: number }[] = []
    for (let d = DOT + 2; d <= FAR; d += 8)
      for (let turn = 0; turn < 16; turn++) {
        // Round the marker, from its right; the label's near side or corner is d away
        const [dx, dy] = [Math.cos((turn * Math.PI) / 8), Math.sin((turn * Math.PI) / 8)]
        const box = { x: at[0] + dx * (d + lw / 2) - lw / 2, y: at[1] + dy * (d + lh / 2) - lh / 2, w: lw, h: lh }
        const off = Math.max(0, -box.x, box.x + lw - w) + Math.max(0, -box.y, box.y + lh - h)
        const [nx, ny] = nearest(box, at)
        options.push({ box, cost: Math.hypot(nx - at[0], ny - at[1]) + 2 * off + turn / 16 })
      }
    options.sort((a, b) => a.cost - b.cost)
    const fit = options.find(({ box }) => {
      const line = along(at, nearest(box, at))
      return (
        !placed.some((p) => overlaps(p, box) || line.some((q) => has(p, q))) &&
        !dots.some((p) => overlaps(p, box)) &&
        !lines.some((l) => l.some((q) => has(box, q)))
      )
    })
    if (!fit) throw new Error(`No room for a label at ${at}`)
    placed.push(fit.box)
    lines.push(along(at, nearest(fit.box, at)))
    out[i] = fit.box
  }
  return out
}

const nameOf = (key: string) => roomName(Number.parseInt(key.slice(0, 2), 16), Number.parseInt(key.slice(2), 16)) ?? key
const itemName = (n: number) => itemByRecord(n)?.name ?? `Item ${n}`

export type Marker = { kind: 'exit' | 'save' | 'pickup'; at: Point; lines: string[]; to?: string }
export const markersOf = ({ size: [w, h], exits, save, pickups }: RoomMap): Marker[] => {
  const px = ([x, y]: number[]): Point => [(x * w) / 100, (y * h) / 100]
  return [
    ...exits.map(({ to, at }) => ({ kind: 'exit' as const, at: px(at), lines: [`To ${nameOf(to)}`], to })),
    ...(save ? [{ kind: 'save' as const, at: px(save), lines: ['Save point'] }] : []),
    ...pickups.map(({ at, items = [], gold }) => ({
      kind: 'pickup' as const,
      at: px(at),
      lines: gold ? [`${gold} Gold`] : items.map(itemName),
    })),
  ]
}

const place = ({ x, y }: { x: number; y: number }) => `left:${Math.round(x)}px;top:${Math.round(y)}px`

// One room's map. Labels may stick out past the picture, so the figure is as large as they need
const figure = (key: string) => {
  const room = MAPS[key]
  const [w, h] = room.size
  const markers = markersOf(room)
  const boxes = placeLabels(
    markers.map((m) => ({ at: m.at, ...labelSize(m.lines) })),
    w,
    h,
  )
  const edge = [{ x: 0, y: 0, w, h }, ...boxes, ...markers.map((m) => dotBox(m.at))]
  const left = Math.floor(Math.min(...edge.map((b) => b.x)))
  const top = Math.floor(Math.min(...edge.map((b) => b.y)))
  const width = Math.ceil(Math.max(...edge.map((b) => b.x + b.w))) - left
  const height = Math.ceil(Math.max(...edge.map((b) => b.y + b.h))) - top
  const lines = markers.map(({ at }, i) => {
    const [x, y] = nearest(boxes[i], at)
    return `M${Math.round(at[0])} ${Math.round(at[1])}L${Math.round(x)} ${Math.round(y)}`
  })
  const labels = markers.map(({ kind, at, lines: words, to }, i) => {
    const tag = to && MAPS[to] ? `a href="#${to}"` : 'span'
    const [dx, dy] = [at[0] - DOT - left, at[1] - DOT - top]
    return `<i class="${kind}" style="${place({ x: dx, y: dy })}"></i>
<${tag} class="label ${kind}" style="${place({ x: boxes[i].x - left, y: boxes[i].y - top })}">${words.map(esc).join('<br />')}</${tag[0] === 'a' ? 'a' : 'span'}>`
  })
  return `<div class="map-scroll"><div class="map" style="width:${width}px;height:${height}px">
<img src="/room-maps/${room.image}.webp" alt="Map of ${esc(nameOf(key))}" width="${w}" height="${h}" loading="lazy" style="${place({ x: -left, y: -top })}" />
<svg viewBox="${left} ${top} ${width} ${height}" aria-hidden="true"><path d="${lines.join('')}" /></svg>
${labels.join('\n')}
</div></div>`
}

export const fillMaps = (html: string) => {
  // Sorted, as an object puts the keys that are whole numbers (2000, not 2C00) before the rest
  const keys = Object.keys(MAPS).sort()
  // The Black Forest, and a town's copy for later scenes, have no area name: their first room's does
  const areaOf = (key: string) => {
    const known = AREAS[Number.parseInt(key.slice(0, 2), 16)]
    const first = nameOf(keys.find((k) => k.startsWith(key.slice(0, 2))) ?? key).replace(/,.*| \d+$/, '')
    return known ?? Object.values(AREAS).find((a) => a.toLowerCase() === first.toLowerCase()) ?? first
  }
  const areas = [...Map.groupBy(keys, areaOf)]
  const id = (area: string) => area.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  const sections = areas.map(([area, keys]) => {
    const drawn = new Map<string, string>()
    const names = new Map<string, number>()
    const rooms = keys.map((key) => {
      // The same room at another point in the story: one map if nothing differs, else numbered
      const { image, exits, pickups, save } = MAPS[key]
      const same = JSON.stringify([nameOf(key), image, exits.map((e) => [nameOf(e.to), e.at]), pickups, save])
      if (drawn.has(same)) return `<span id="${key}"></span>`
      drawn.set(same, key)
      const n = (names.get(nameOf(key)) ?? 0) + 1
      names.set(nameOf(key), n)
      return `<h3 id="${key}">${esc(nameOf(key))}${n > 1 ? ` (${n})` : ''}</h3>\n${figure(key)}`
    })
    return `<section class="window" id="${id(area)}">\n<h2>${esc(area)}</h2>\n${rooms.join('\n')}\n</section>`
  })
  const fill: Record<string, string> = {
    '%MAPS_COUNT%': String(Object.keys(MAPS).length),
    '<!--maps:areas-->': areas.map(([area]) => `<li><a href="#${id(area)}">${esc(area)}</a></li>`).join('\n'),
    '<!--maps:rooms-->': sections.join('\n'),
  }
  return Object.entries(fill).reduce((page, [mark, text]) => page.replaceAll(mark, () => text), html)
}

export const mapsPage = (): Plugin => ({
  name: 'maps-page',
  transformIndexHtml: {
    order: 'post',
    handler: (html, { filename }) => (basename(filename) === 'maps.html' ? fillMaps(html) : undefined),
  },
})
