// The /maps page's camera, no DOM. The game's units, y up; the maps' north (up) is -z, which a turn of 0 looks along
export type Vec = [number, number, number]
export type Camera = { at: Vec; turn: number; tilt: number } // radians; a tilt below 0 looks down

export const FOV = Math.PI / 3
const NEAR = 4

export const axes = ({ turn, tilt }: Camera): { right: Vec; up: Vec; ahead: Vec } => {
  const [st, ct, sp, cp] = [Math.sin(turn), Math.cos(turn), Math.sin(tilt), Math.cos(tilt)]
  return { right: [ct, 0, st], up: [-st * sp, cp, ct * sp], ahead: [st * cp, sp, -ct * cp] }
}
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

// World to clip space, by columns as WebGL takes it, with nothing too far to see. `covered` is how much of the width, from
// the left, a window is over: the aspect is the rest's, and what's looked at is in the middle of that
export const matrix = (camera: Camera, aspect: number, covered = 0): number[] => {
  const { right, up, ahead } = axes(camera)
  // FOV is the shorter side's, so a tall phone sees as much across as a wide screen does down
  const zoom = 1 / Math.tan(FOV / 2)
  const [sx, sy] = aspect > 1 ? [zoom / aspect, zoom] : [zoom, zoom * aspect]
  const [r, u, a] = [right, up, ahead].map((v) => dot(v, camera.at))
  const across = (x: number, w: number) => x * sx * (1 - covered) + w * covered
  return [
    ...[0, 1, 2].flatMap((i) => [across(right[i], ahead[i]), up[i] * sy, ahead[i], ahead[i]]),
    ...[across(-r, -a), -u * sy, -a - 2 * NEAR, -a],
  ]
}

// Where a place is on the screen, as 0 to 1 from the top left, and how far ahead; undefined when it's behind
export const project = (m: number[], [x, y, z]: Vec) => {
  const [cx, cy, , w] = [0, 1, 2, 3].map((i) => m[i] * x + m[4 + i] * y + m[8 + i] * z + m[12 + i])
  return w > NEAR ? { x: cx / w / 2 + 0.5, y: 0.5 - cy / w / 2, far: w } : undefined
}

export const move = (camera: Camera, right: number, up: number, ahead: number) => {
  const a = axes(camera)
  for (const i of [0, 1, 2]) camera.at[i] += a.right[i] * right + a.ahead[i] * ahead
  camera.at[1] += up
}

export const look = (camera: Camera, turn: number, tilt: number) => {
  camera.turn = (camera.turn + turn) % (2 * Math.PI)
  camera.tilt = Math.min(Math.max(camera.tilt + tilt, -Math.PI / 2), Math.PI / 2)
}

// To an angle by going around a place, which stays where it is on the screen
export const turnAbout = (camera: Camera, place: Vec, turn: number, tilt: number) => {
  const { right, up, ahead } = axes(camera)
  const to = place.map((n, i) => n - camera.at[i]) as Vec
  const [r, u, a] = [right, up, ahead].map((v) => dot(v, to))
  Object.assign(camera, { turn, tilt })
  const now = axes(camera)
  camera.at = place.map((n, i) => n - now.right[i] * r - now.up[i] * u - now.ahead[i] * a) as Vec
}

// How far a place is, and which way: clockwise from straight up the screen, as the game's compass has it. The game takes it from the
// player; here it's from what's in the middle of the view, on the level of that place. Nearer level there's less and less
// to look down on, so it comes back to the camera itself
export const wayTo = ({ at, turn, tilt }: Camera, [x, y, z]: Vec, from?: Vec) => {
  const down = at[1] - y
  const far = tilt < 0 && down > 0 ? (down / Math.tan(-tilt)) * Math.min(1, (tilt / 0.5) ** 2) : 0
  const [fx, , fz] = from ?? [at[0] + Math.sin(turn) * far, 0, at[2] - Math.cos(turn) * far]
  return { turn: Math.atan2(x - fx, fz - z) - turn, far: Math.hypot(x - fx, z - fz) }
}

// How big the compass's green disc is, that far from the place: nothing once there. The game's own numbers (0x5D9456), one
// set for rooms it has as wide and one for the rest
export const discSize = (far: number, wide = false) => {
  if (wide) return far <= 1000 ? 0 : Math.min(0.3 + ((far - 1000) / 11000) * 0.7, 1)
  return far <= 1600 ? (far / 1600) * 0.8 : Math.min(0.8 + ((far - 1600) / 5900) * 0.2, 1)
}

const back = (reach: number) => (reach * 1.15) / Math.tan(FOV / 2) + 100

// Over a place, from the south as the game mostly looks, far enough back to see `reach` either side of it
export const overview = ([x, y, z]: Vec, reach: number, tilt = -0.9): Camera => {
  const far = back(reach)
  return { at: [x, y - Math.sin(tilt) * far, z + Math.cos(tilt) * far], turn: 0, tilt }
}

// A world map's, as a web map's: always straight down, no higher than it starts and with its middle on the picture
// (`reach` is half its width, and it's 4:3). `zoom` is how many times higher to go, keeping what's at `about` where it
// is, then `drag` slides the picture. Both are in pixels, `about` from the middle, and `side` is the view's shorter side
export const slide = (camera: Camera, reach: number, side: number, drag: number[], zoom = 1, about = [0, 0]) => {
  const within = (n: number, least: number, most: number) => Math.min(Math.max(n, least), most)
  const [x, was, z] = camera.at
  const y = within(was * zoom, 400, back(reach))
  const pixel = (2 * Math.tan(FOV / 2)) / side // from a height of 1
  const [dx, dz] = [0, 1].map((i) => (about[i] * (was - y) - drag[i] * y) * pixel)
  camera.at = [within(x + dx, -reach, reach), y, within(z + dz, -reach * 0.75, reach * 0.75)]
  camera.turn = 0
  camera.tilt = -Math.PI / 2
}

// The address: #2000, or with where the camera is, #2000;x,y,z,turn,tilt (degrees)
export const toHash = (room: string, { at, turn, tilt }: Camera) =>
  `#${room};${[...at.map(Math.round), ...[turn, tilt].map((r) => Math.round((r * 1800) / Math.PI) / 10)].join(',')}`
export const fromHash = (hash: string): { room: string; camera?: Camera } => {
  const [room, place = ''] = decodeURIComponent(hash.slice(1)).split(';')
  const n = place.split(',').map(Number)
  if (n.length !== 5 || !n.every(Number.isFinite)) return { room: room.toUpperCase() }
  const camera: Camera = { at: [n[0], n[1], n[2]], turn: 0, tilt: 0 }
  look(camera, (n[3] * Math.PI) / 180, (n[4] * Math.PI) / 180)
  return { room: room.toUpperCase(), camera }
}
