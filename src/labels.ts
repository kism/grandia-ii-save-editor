// Where the names go in the /maps page: none on another, on a marker, on a line, or under a window. No DOM
export type Box = { x: number; y: number; w: number; h: number }
type Point = [number, number]
type Spot = { x: number; y: number; cost: number } // a name's corner, from its marker

const DOT = 9 // half a marker, and a little
const FAR = 260 // how far from its marker a name may go
const STAY = 40 // how much nearer another place must be for a name to move there, or they'd flicker as the view turns

export const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const dotBox = ([x, y]: Point): Box => ({ x: x - DOT, y: y - DOT, w: 2 * DOT, h: 2 * DOT })

// Where a name's line back to its marker meets it
export const nearest = (b: Box, [x, y]: Point): Point => [
  Math.min(Math.max(x, b.x), b.x + b.w),
  Math.min(Math.max(y, b.y), b.y + b.h),
]

// Which side of the line from a to b the point c is
const side = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
type Line = [Point, Point]
export const crosses = ([a, b]: Line, [c, d]: Line) =>
  side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
const within = (b: Box, [x, y]: Point) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h
export const through = (line: Line, { x, y, w, h }: Box) =>
  line.some((p) => within({ x, y, w, h }, p)) ||
  crosses(line, [
    [x, y],
    [x + w, y + h],
  ]) ||
  crosses(line, [
    [x + w, y],
    [x, y + h],
  ])

// Every place a name of this size may go, the best first: just above its marker, then as near as can be all round it
export const spotsFor = (w: number, h: number): Spot[] => {
  const spots: Spot[] = [{ x: -w / 2, y: -h - DOT - 5, cost: 0 }]
  for (let d = DOT + 3; d <= FAR; d += 10)
    for (let turn = 0; turn < 16; turn++) {
      const [dx, dy] = [Math.cos((turn * Math.PI) / 8), Math.sin((turn * Math.PI) / 8)]
      const spot = { x: dx * (d + w / 2) - w / 2, y: dy * (d + h / 2) - h / 2 }
      const [nx, ny] = nearest({ ...spot, w, h }, [0, 0])
      // Above rather than below, if they're as near
      spots.push({ ...spot, cost: Math.hypot(nx, ny) + 4 * (1 + dy) })
    }
  return spots.sort((a, b) => a.cost - b.cost)
}

export type Name = { at: Point; w: number; h: number; spots: Spot[]; last?: Spot }
export type Place = { box: Box; spot: Spot }
// Each name's place, in the order given (the nearest marker first), or none if there's no room for it: its marker still
// shows. last: the spot it had, to stay in while that will do. windows: what covers the picture, which no name goes under
export const placeNames = (names: Name[], w: number, h: number, windows: Box[]): (Place | undefined)[] => {
  const dots = names.map((n) => dotBox(n.at))
  const placed: Box[] = [...windows]
  const lines: Line[] = []
  return names.map(({ at, w: nw, h: nh, spots, last }, i) => {
    if (nw > w || nh > h) return undefined
    const place = (spot: Spot): Place | undefined => {
      // Slid along to be all on the screen
      const x = Math.min(Math.max(at[0] + spot.x, 0), w - nw)
      const y = Math.min(Math.max(at[1] + spot.y, 0), h - nh)
      const box = { x, y, w: nw, h: nh }
      const line: Line = [at, nearest(box, at)]
      const clear =
        !placed.some((p) => overlaps(p, box) || through(line, p)) &&
        !dots.some((d, k) => overlaps(d, box) || (k !== i && !within(d, at) && through(line, d))) &&
        !lines.some((l) => through(l, box) || crosses(l, line))
      return clear ? { box, spot } : undefined
    }
    let found = last && place(last)
    for (const spot of spots) {
      if (found && spot.cost > found.spot.cost - STAY) break
      const better = place(spot)
      if (better) {
        found = better
        break
      }
    }
    if (!found) return undefined
    placed.push(found.box)
    lines.push([at, nearest(found.box, at)])
    return found
  })
}
