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

// World to clip space, by columns as WebGL takes it, with nothing too far to see
export const matrix = (camera: Camera, aspect: number): number[] => {
  const { right, up, ahead } = axes(camera)
  // FOV is the shorter side's, so a tall phone sees as much across as a wide screen does down
  const zoom = 1 / Math.tan(FOV / 2)
  const [sx, sy] = aspect > 1 ? [zoom / aspect, zoom] : [zoom, zoom * aspect]
  const [r, u, a] = [right, up, ahead].map((v) => dot(v, camera.at))
  return [
    ...[0, 1, 2].flatMap((i) => [right[i] * sx, up[i] * sy, ahead[i], ahead[i]]),
    ...[-r * sx, -u * sy, -a - 2 * NEAR, -a],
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

// Over a place, from the south as the game mostly looks, far enough back to see `reach` either side of it
export const overview = ([x, y, z]: Vec, reach: number): Camera => {
  const tilt = -0.9
  const back = (reach * 1.15) / Math.tan(FOV / 2) + 100
  return { at: [x, y - Math.sin(tilt) * back, z + Math.cos(tilt) * back], turn: 0, tilt }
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
