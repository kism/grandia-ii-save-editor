// The /maps page (maps.html): fly through a room's model. The list of rooms is in the page already (scripts/viewer-page.ts),
// and the address says which one and from where, so any view can be linked to
import {
  axes,
  type Camera,
  discSize,
  fromHash,
  look,
  matrix,
  move,
  overview,
  project,
  slide,
  toHash,
  turnAbout,
  type Vec,
  wayTo,
} from './camera.ts'
import { parseGlb, unzip } from './glb.ts'
import { type Box, type Name, nearest, placeNames, spotsFor } from './labels.ts'
import type { Progress } from './pickups.ts'
import models from './room-models.json' with { type: 'json' }
import { roomView } from './room-view.ts'
import { itemByRecord, roomName } from './save.ts'
import { loadLanguage, t, translatePage } from './strings.ts'
import './tooltip.ts'

type Room = {
  name?: string // the world maps', where the game just has WORLD MAP
  model: string // whose file: some rooms are another's twin
  size: number
  view: number[] // what to look at first: its middle, how far it reaches, and the tilt if not the usual
  exits: { to: string; at: number[] }[]
  pickups: { at: number[]; bit: number; items?: number[]; gold?: number }[]
  save?: number[]
  compass?: ({ to?: string; name?: string; at: number[] } | null)[] // what the game's can be set to, by its number
  north?: number // where the compass has it, in degrees back from the map's own
  wide?: boolean // its compass's disc starts to shrink from further off
  sky?: number // one of public/skies/, outdoors
}
const ROOMS = models as Record<string, Room>
const START = '2000'

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const canvas = byId<HTMLCanvasElement>('view')

// The editor's View location window (ui/places.tsx) is this page in a frame, in the editor's language, without the list of
// rooms. What it shows of the save it reads off the frame's element: an address would go to the server
const host = window.frameElement as HTMLElement | null
if (host) {
  await loadLanguage()
  translatePage()
  const { look } = host.ownerDocument.documentElement.dataset
  if (look && look !== 'boring') document.documentElement.dataset.look = look
  byId('rooms-body').hidden = true
}
// The save to show the items collected of: the frame's, or on the page itself the last one opened in the editor (files.ts),
// while its box is ticked
const showPickups = byId<HTMLInputElement>('show-pickups')
let save: Progress | null = null
// The game itself, on the dev server while it's running (scripts/live-game.ts), instead of any save
let live: Progress | null = null
// A bit for each pickup, from the high one down
const taken = (bit: number) => !!save && (save.collected[bit >> 3] & (0x80 >> (bit & 7))) !== 0

const marks = byId('marks')
const status = byId('status')
const nameInGame = (key: string) =>
  t(roomName(Number.parseInt(key.slice(0, 2), 16), Number.parseInt(key.slice(2), 16)) ?? key)
const nameOf = (key: string) => t(ROOMS[key]?.name ?? nameInGame(key))
const links = [...document.querySelectorAll<HTMLAnchorElement>('#rooms-list a')]

const view = roomView(canvas)
if (!view) status.textContent = t('This browser has no WebGL 2, which the maps need.')

let room = ''
let camera: Camera = overview([0, 0, 0], 1000)
let loading: AbortController | undefined

// The world maps are flat pictures (the only rooms with names of their own), so they're moved as a web map is, never turned
const flat = () => !!ROOMS[room]?.name
// How much of the picture's left the list of rooms is over (findCovered): what's looked at is in the middle of the rest
let beside = 0
const slideBy = (drag: number[], zoom?: number, about?: number[]) =>
  slide(camera, ROOMS[room].view[3], Math.min(canvas.clientWidth - beside, canvas.clientHeight), drag, zoom, about)
const fromMiddle = (x: number, y: number) => {
  const { left, top, width, height } = canvas.getBoundingClientRect()
  return [x - left - (width + beside) / 2, y - top - height / 2]
}

// ---- What's marked in the room

type Mark = Omit<Name, 'at'> & { at: Vec; dot: HTMLElement; label: HTMLElement; line: SVGElement }
let marked: Mark[] = []
// The lines from the names to their spots, under both
const leads = document.createElementNS('http://www.w3.org/2000/svg', 'svg')

const mark = (kind: string, at: number[], lines: string[], to?: string) => {
  const label = document.createElement(to ? 'a' : kind.endsWith('taken') ? 's' : 'span')
  if (label instanceof HTMLAnchorElement) label.href = `#${to}`
  label.className = `label ${kind}`
  label.textContent = lines.join('\n')
  const dot = document.createElement('i')
  dot.className = kind
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  line.setAttribute('class', kind)
  leads.append(line)
  marks.append(dot, label)
  // A wrapped one (viewer.css) is as wide as it may be, not as its words are
  const words = document.createRange()
  words.selectNodeContents(label)
  label.style.width = `${Math.ceil(words.getBoundingClientRect().width) + 8}px`
  const [w, h] = [label.offsetWidth, label.offsetHeight]
  return { at: at as Vec, dot, label, line, w, h, spots: spotsFor(w, h) }
}

// What the game says of each item, by name if there's more than one
const describe = (items: number[]) =>
  [...new Set(items)]
    .map(itemByRecord)
    .map((item, _, { length }) => {
      const [name, says] = [t(item?.name ?? ''), t(item?.description ?? '')]
      return length > 1 ? `${name}: ${says}` : says
    })
    .join('\n')

const markRoom = ({ exits, pickups, save: point }: Room) => {
  leads.replaceChildren()
  marks.replaceChildren(leads)
  marked = [
    ...exits.map(({ to, at }) => mark('exit', at, [t('To {place}', { place: nameInGame(to) })], ROOMS[to] && to)),
    ...(point ? [mark('save', point, [t('Save point')])] : []),
    ...(save?.room === room && !flat() && save.at.every(Number.isFinite)
      ? [mark('you', save.at, [t('You are here')])]
      : []),
    ...pickups.map(({ at, bit, items = [], gold }) => {
      const it = mark(
        taken(bit) ? 'pickup taken' : 'pickup',
        at,
        gold ? [t('{n} Gold', { n: gold })] : items.map((n) => t(itemByRecord(n)?.name ?? `Item ${n}`)),
      )
      if (items.length) it.label.title = describe(items)
      return it
    }),
  ]
}

// The windows over the picture, where names would be hidden
let covered: Box[] = []
const findCovered = () => {
  const { left, top } = canvas.getBoundingClientRect()
  covered = [byId('rooms'), byId('here'), compass].map((el) => {
    const { x, y, width, height } = el.getBoundingClientRect()
    return { x: x - left, y: y - top, w: width, h: height }
  })
  // On a phone it's over all of it
  beside = byId('rooms-body').hidden || narrow.matches ? 0 : covered[0].x + covered[0].w
}

const isCovered = (x: number, y: number) => covered.some((b) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h)

// The running game's enemies: only dots, as there can be a dozen, all on the move
const enemyDots: HTMLElement[] = []
const placeEnemies = (m: number[]) => {
  const { clientWidth: w, clientHeight: h } = canvas
  const enemies = live?.room === room && !flat() ? (live.enemies ?? []) : []
  while (enemyDots.length < enemies.length) {
    const dot = document.createElement('i')
    dot.className = 'enemy'
    enemyDots.push(dot)
  }
  enemyDots.forEach((dot, i) => {
    const on = enemies[i] && project(m, enemies[i] as Vec)
    dot.hidden = !on || isCovered(on.x * w, on.y * h)
    // Turned into a diamond here: CSS's own rotate would turn where it goes as well
    if (on) dot.style.transform = `translate(${Math.round(on.x * w)}px, ${Math.round(on.y * h)}px) rotate(45deg)`
    // markRoom clears them away with the rest
    if (!dot.isConnected) marks.append(dot)
  })
}

// Each name by its spot, the nearest spot first (labels.ts), with a line to it if it's had to go further off
const placeMarks = (m: number[]) => {
  const { clientWidth: w, clientHeight: h } = canvas
  const seen: { mark: Mark; far: number; at: [number, number] }[] = []
  for (const mark of marked) {
    const on = project(m, mark.at)
    const [x, y] = on ? [on.x * w, on.y * h] : [-1, -1]
    const shows = x >= 0 && x <= w && y >= 0 && y <= h && !isCovered(x, y)
    mark.dot.hidden = !shows
    mark.label.hidden = true
    mark.line.removeAttribute('d')
    if (on && shows) seen.push({ mark, far: on.far, at: [x, y] })
  }
  seen.sort((a, b) => a.far - b.far)
  const places = placeNames(
    seen.map(({ mark, at }) => ({ ...mark, at })),
    w,
    h,
    covered,
  )
  seen.forEach(({ mark, at: [x, y] }, i) => {
    mark.dot.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
    const place = places[i]
    mark.last = place?.spot
    mark.label.hidden = !place
    if (!place) return
    const box = { ...place.box, x: Math.round(place.box.x), y: Math.round(place.box.y) }
    mark.label.style.transform = `translate(${box.x}px, ${box.y}px)`
    const [nx, ny] = nearest(box, [x, y])
    if (Math.hypot(nx - x, ny - y) > 16) mark.line.setAttribute('d', `M${x} ${y}L${nx} ${ny}`)
  })
}

// ---- The game's compass: the ring's jewel to the north, the arrow to one of the places the game has it point to, and in a
// room where that's none, to the ways out. The green disc shrinks as that gets near. In the running game's room it does what the game's does

const compass = byId<HTMLButtonElement>('compass')
const face = compass.querySelector('.compass-face') as HTMLElement
const [disc, ring, arrow] = face.children as unknown as HTMLElement[]
type Place = { to?: string; name?: string; at: number[] } | null
let target = 0
let pointing: Place | undefined
const inGame = () => (live?.room === room ? live.compass : undefined)
// By bead. The game can have one left out, its bead black
const places = (): Place[] => {
  const { compass: all, exits = [] } = ROOMS[room] ?? {}
  return inGame()?.places.map((n) => (n === null ? null : (all?.[n] ?? null))) ?? all?.filter((p) => p) ?? exits
}

const setCompass = (n: number) => {
  target = n
  const all = places()
  const to = all[n]
  const place = to && (to.to ? nameInGame(to.to) : t(to.name ?? 'Unnamed place'))
  const choice = !inGame() && all.length > 1
  compass.hidden = flat()
  compass.disabled = !choice
  compass.ariaLabel = place ? t('Compass, pointing to {place}', { place }) : t('Compass')
  if (choice) compass.title = t('Point to the next place')
  else compass.removeAttribute('title')
  arrow.hidden = disc.hidden = !to
  // A bead on the rim for each, clockwise from the top. It has eight; one room has more places than that
  for (const old of face.querySelectorAll('.bead')) old.remove()
  for (const [i, p] of all.slice(0, 8).entries()) {
    if (!p) continue
    const bead = document.createElement('i')
    bead.className = i === n % 8 ? 'bead at' : 'bead'
    const turn = ((22.5 + 45 * i) * Math.PI) / 180
    bead.style.translate = `${47.5 * Math.sin(turn)}px ${-47.5 * Math.cos(turn)}px`
    face.append(bead)
  }
  // Its name shows for a moment, as in the game
  if (to === pointing) return
  pointing = to
  const name = byId('compass-name')
  name.textContent = place ?? ''
  for (const old of name.getAnimations()) old.cancel()
  if (place) name.animate({ opacity: [1, 1, 0], visibility: 'visible', offset: [0, 0.9, 1] }, 2500)
}
// As the game has it, else on, not back, coming from another room
const startCompass = (came?: string) =>
  setCompass(
    inGame()?.set ??
      Math.max(
        places().findIndex((p) => p?.to !== came),
        0,
      ),
  )
compass.addEventListener('click', () => {
  setCompass((target + 1) % places().length)
  draw()
})
// From the running game's player, as there, else from what's looked at
const turnCompass = () => {
  ring.style.rotate = `${-camera.turn - ((ROOMS[room]?.north ?? 0) * Math.PI) / 180}rad`
  const to = places()[target]
  const player = live?.room === room && live.at.every(Number.isFinite) ? (live.at as Vec) : undefined
  if (!to) return
  const { turn, far } = wayTo(camera, to.at as Vec, player)
  arrow.style.rotate = `${turn}rad`
  disc.style.scale = `${discSize(far, ROOMS[room].wide)}`
}

// ---- Drawing: only when something has changed

let due = false
let before = 0
const draw = () => {
  if (due) return
  due = true
  requestAnimationFrame(frame)
}

let remember = 0
const rememberView = () => {
  clearTimeout(remember)
  remember = window.setTimeout(() => {
    // Not over the address of another room, just asked for and about to be opened
    const { room: asked } = fromHash(location.hash)
    if (asked === room || !ROOMS[asked]) history.replaceState(null, '', toHash(room, camera))
  }, 300)
}

// While it turns with the game's camera, only the tilt is left to choose: from level to straight down, around the player
let isLocked = () => false
const lookBy = (turn: number, tilt: number) => {
  if (!live || !isLocked()) return look(camera, turn, tilt)
  turnAbout(camera, live.at as Vec, camera.turn, Math.min(Math.max(camera.tilt + tilt, -Math.PI / 2), 0))
}

const held = new Set<string>()
const MOVES: Record<string, Vec> = {
  ...{ KeyW: [0, 0, 1], KeyS: [0, 0, -1], KeyA: [-1, 0, 0], KeyD: [1, 0, 0], KeyE: [0, 1, 0], KeyQ: [0, -1, 0] },
}
const TURNS: Record<string, [number, number]> = {
  ...{ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] },
}
// Units a second: a big place's end is as many seconds off as a small one's, within reason
const speed = () => Math.min(Math.max((ROOMS[room]?.view[3] ?? 1000) * 0.6, 300), 2500)

function frame(now: number) {
  due = false
  const seconds = before ? Math.min((now - before) / 1000, 0.1) : 1 / 60
  const faster = held.has('ShiftLeft') || held.has('ShiftRight') ? 4 : 1
  const step = speed() * seconds * faster
  let going = false
  for (const code of held) {
    if (flat()) {
      const [right, higher, up] = MOVES[code] ?? [TURNS[code]?.[0] ?? 0, 0, TURNS[code]?.[1] ?? 0]
      const pixels = 600 * seconds * faster
      slideBy([-right * pixels, up * pixels], Math.exp(higher * seconds * faster))
    } else if (MOVES[code]) move(camera, ...(MOVES[code].map((n) => n * step) as Vec))
    else if (TURNS[code]) lookBy(TURNS[code][0] * seconds * 1.5, TURNS[code][1] * seconds * 1.5)
    going ||= !!(MOVES[code] || TURNS[code])
  }
  before = going ? now : 0
  if (going) {
    rememberView()
    draw()
  }
  const scale = window.devicePixelRatio
  const [w, h] = [Math.round(canvas.clientWidth * scale), Math.round(canvas.clientHeight * scale)]
  if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h })
  const m = matrix(camera, (w - beside * scale) / h, beside / canvas.clientWidth)
  view?.draw({ camera: m, at: camera.at, ...axes(camera) })
  placeMarks(m)
  turnCompass()
  if (import.meta.env.DEV) placeEnemies(m)
}
const moved = () => {
  rememberView()
  draw()
}

// ---- Loading a room

const fetchModel = async ({ model, size }: Room, signal: AbortSignal) => {
  const response = await fetch(`/room-models/${model}.glb.gz`, { signal })
  if (!response.ok || !response.body) throw new Error(`the server said ${response.status}`)
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let got = 0
  for (const reader = response.body.getReader(); ; ) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    got += value.length
    status.textContent = t('Loading {n}%', { n: Math.min(Math.round((got / size) * 100), 99) })
  }
  return unzip(new Uint8Array(await new Blob(chunks).arrayBuffer()))
}

// After the room, which does without if it won't load. The sea's horizon is lower in its picture than the others' land,
// and the clouds' higher
const showSky = async (n: number, signal: AbortSignal) => {
  const response = await fetch(`/skies/${n}.webp`, { signal }).catch(() => undefined)
  if (!response?.ok) return
  const image = await createImageBitmap(await response.blob())
  if (signal.aborted) return
  view?.setSky(image, { 158: 0.6, 159: 0.93 }[n] ?? (n >= 154 ? 0.82 : 0.7))
  draw()
}

const start = ({ view: [x, y, z, reach, tilt] }: Room) => overview([x, y, z], reach, tilt)

const go = async () => {
  const { room: asked, camera: place } = fromHash(location.hash)
  const key = ROOMS[asked] ? asked : START
  if (key === room) {
    camera = place ?? start(ROOMS[key])
    if (flat()) slideBy([0, 0])
    return moved()
  }
  loading?.abort()
  loading = new AbortController()
  const { signal } = loading
  const came = room
  room = key
  const now = ROOMS[key]
  camera = place ?? start(now)
  // An address may have it turned
  if (flat()) slideBy([0, 0])
  document.body.toggleAttribute('data-flat', flat())
  byId('name').textContent = nameOf(key)
  startCompass(came)
  document.title = `${nameOf(key)}: Grandia II maps`
  // A twin that isn't in the list is marked as the one that is
  const link =
    links.find((a) => a.hash === `#${key}`) ??
    links.find((a) => ROOMS[a.hash.slice(1)].model === now.model && a.text === nameOf(key))
  for (const a of links) a.toggleAttribute('aria-current', a === link)
  link?.scrollIntoView({ block: 'nearest' })
  if (narrow.matches) showRooms(false)
  if (!view) return
  view.clear()
  markRoom(now)
  status.textContent = t('Loading {n}%', { n: 0 })
  draw()
  try {
    const got = await fetchModel(now, signal)
    if (!(await view.load(parseGlb(got), () => !signal.aborted))) return
    if (now.sky) showSky(now.sky, signal)
    status.textContent = ''
    // So the keys fly it at once
    if (host) canvas.focus({ preventScroll: true })
    moved()
  } catch (e) {
    if (signal.aborted) return
    room = '' // so choosing it again tries again
    status.textContent = t("Couldn't load this room: {error}", { error: e instanceof Error ? e.message : String(e) })
  }
}

// ---- The mouse, fingers and keys

// On the whole stage, not just the picture, so a drag can start on a name too; one that hasn't moved is a click on it
const stage = byId('stage')
const fingers = new Map<number, { x: number; y: number }>()
let from = { x: 0, y: 0 }
let dragged = false
stage.addEventListener('pointerdown', (e) => {
  if (e.target === canvas) canvas.focus({ preventScroll: true })
  if (!fingers.size) {
    from = { x: e.clientX, y: e.clientY }
    dragged = false
  }
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
})
for (const type of ['pointerup', 'pointercancel'] as const)
  window.addEventListener(type, (e) => fingers.delete(e.pointerId))
stage.addEventListener(
  'click',
  (e) => {
    if (dragged) e.preventDefault()
  },
  true,
)
stage.addEventListener('dragstart', (e) => e.preventDefault())
stage.addEventListener('pointermove', (e) => {
  const was = fingers.get(e.pointerId)
  if (!was) return
  if (!dragged && fingers.size < 2 && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 4) return
  dragged = true
  stage.setPointerCapture(e.pointerId)
  const [dx, dy] = [e.clientX - was.x, e.clientY - was.y]
  const pan = speed() / 400
  const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1]
  const apart = other && Math.hypot(e.clientX - other.x, e.clientY - other.y)
  const wasApart = other && Math.hypot(was.x - other.x, was.y - other.y)
  if (flat()) {
    // Two fingers zoom about the middle of them, which goes half as far as the one that's moved
    if (other && apart && wasApart)
      slideBy([dx / 2, dy / 2], wasApart / apart, fromMiddle((was.x + other.x) / 2, (was.y + other.y) / 2))
    else slideBy([dx, dy])
  } else if (apart !== undefined && wasApart !== undefined) {
    move(camera, (-dx * pan) / 2, (dy * pan) / 2, (apart - wasApart) * pan * 2)
  } else if (e.buttons & 6) move(camera, -dx * pan, dy * pan, 0)
  // A mouse turns your head; a finger holds the scene
  else lookBy(dx * (e.pointerType === 'mouse' ? 0.004 : -0.005), dy * (e.pointerType === 'mouse' ? -0.004 : 0.005))
  Object.assign(was, { x: e.clientX, y: e.clientY })
  moved()
})
stage.addEventListener('contextmenu', (e) => e.preventDefault())
stage.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault()
    const pixels = e.deltaY * (e.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 1 : 30)
    // A pinch on a trackpad comes as a wheel with Ctrl, in smaller steps
    if (flat()) slideBy([0, 0], Math.exp(pixels * (e.ctrlKey ? 0.01 : 0.002)), fromMiddle(e.clientX, e.clientY))
    else move(camera, 0, 0, (-pixels * speed()) / 1000)
    moved()
  },
  { passive: false },
)

const typing = (t: EventTarget | null) => t instanceof HTMLInputElement
window.addEventListener('keydown', (e) => {
  // A key pressed in a frame doesn't reach the window it's in
  if (e.key === 'Escape') host?.closest('dialog')?.close()
  if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return
  // The arrows scroll the list of rooms while that has the focus
  if (TURNS[e.code] && e.target !== canvas && e.target !== document.body) return
  held.add(e.code)
  if (!MOVES[e.code] && !TURNS[e.code]) return
  e.preventDefault()
  draw()
})
window.addEventListener('keyup', (e) => {
  held.delete(e.code)
  // macOS sends no keyup for a letter let go of while Command is down
  if (e.key === 'Meta') held.clear()
})
window.addEventListener('blur', () => held.clear())

// ---- The buttons and the list

const narrow = window.matchMedia('(max-width: 600px)')
const showRooms = (on: boolean) => {
  byId('rooms-body').hidden = !on
  byId('rooms-open').ariaExpanded = String(on)
}
// Names wrap there (viewer.css), so they're measured again
narrow.addEventListener('change', () => {
  markRoom(ROOMS[room])
  draw()
})
byId<HTMLDetailsElement>('controls').open = !narrow.matches && !host
byId('rooms-open').addEventListener('click', () => showRooms(!!byId('rooms-body').hidden))
byId('show-marks').addEventListener('click', (e) => {
  marks.hidden = !marks.hidden
  ;(e.currentTarget as HTMLElement).ariaPressed = String(!marks.hidden)
})
// The save's items in the room and, on the page, how many of each room's in the list
const showSave = () => {
  const last: Progress | null = JSON.parse(host?.dataset.save ?? localStorage.getItem('last-save') ?? 'null')
  byId('pickups').hidden = !last || !!live
  byId('last-save').textContent = last?.name ?? ''
  save = live ?? (host || showPickups.checked ? last : null)
  for (const a of links) {
    const { pickups } = ROOMS[a.hash.slice(1)]
    if (save && pickups.length) a.dataset.count = `${pickups.filter((p) => taken(p.bit)).length}/${pickups.length}`
    else delete a.dataset.count
  }
  if (!ROOMS[room]) return
  markRoom(ROOMS[room])
  draw()
}
showPickups.checked = localStorage.getItem('show-pickups') === '1'
showPickups.addEventListener('change', () => {
  localStorage.setItem('show-pickups', showPickups.checked ? '1' : '0')
  showSave()
})
// Another opened in the editor in another tab
if (!host) window.addEventListener('storage', showSave)
showSave()

// ---- Following the game: the dev server's only, so none of this is in the built site

if (import.meta.env.DEV && !host) {
  const option = (name: string, title: string, key: string, onChange: () => void) => {
    const row = document.createElement('label')
    Object.assign(row, { className: 'option', hidden: true, title })
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.checked = localStorage.getItem(key) === '1'
    box.addEventListener('change', () => {
      localStorage.setItem(key, box.checked ? '1' : '0')
      onChange()
    })
    row.append(box, name)
    byId('pickups').before(row)
    return { row, box }
  }
  const { row: followRow, box: follow } = option(
    'Follow the game',
    'Go where the player goes. Choosing a room stops it. The red diamonds are enemies',
    'follow-game',
    () => follow.checked && goThere(),
  )
  const { row: angleRow, box: angle } = option(
    "Turn with the game's camera",
    'Drag up or down to look from higher or lower',
    'game-angle',
    () => lockAngle(),
  )

  const isSomewhere = (p: Progress) => p.at.every(Number.isFinite)
  // Where the view last went with the player. A battle, with no position, doesn't lose it
  let followed: Progress | null = null
  // To the player's room, and over them, closer than a whole room, once they're somewhere in it
  const goThere = () => {
    if (!live || !ROOMS[live.room]) return
    const { name, view } = ROOMS[live.room]
    const over = !name && isSomewhere(live) ? overview(live.at as Vec, Math.min(view[3], 1500)) : undefined
    if (over && angle.checked && live.turn !== undefined) turnAbout(over, live.at as Vec, live.turn, over.tilt)
    followed = over ? live : null
    // Not a step for the back button
    if (live.room !== room) location.replace(over ? toHash(live.room, over) : `#${live.room}`)
    else if (over) {
      camera = over
      moved()
    }
  }
  // Around the player, so they stay where they are on the screen
  const lockAngle = () => {
    if (live?.turn === undefined || !isLocked() || camera.turn === live.turn) return
    turnAbout(camera, live.at as Vec, live.turn, camera.tilt)
    moved()
  }
  isLocked = () => angle.checked && live?.turn !== undefined && live.room === room && !flat() && isSomewhere(live)
  // An exit or a room in the list
  document.addEventListener('click', (e) => {
    if (e.target instanceof Element && e.target.closest('a[href^="#"]')) follow.checked = false
  })

  new EventSource('/__game').onmessage = ({ data }) => {
    const was = live
    live = JSON.parse(data)
    followRow.hidden = angleRow.hidden = !live
    if (ROOMS[room] && JSON.stringify([was?.room, was?.compass]) !== JSON.stringify([live?.room, live?.compass]))
      startCompass()
    if (live && follow.checked) {
      if (live.room !== room || (isSomewhere(live) && followed?.room !== room)) goThere()
      else if (followed && isSomewhere(live) && String(live.at) !== String(followed.at)) {
        // By as much as the player moved, so it stays turned and as near as it was
        for (const i of [0, 1, 2]) camera.at[i] += live.at[i] - followed.at[i]
        followed = live
        moved()
      }
    }
    lockAngle()
    // Only the player moved: just their mark does, 20 times a second
    const you = marked.find((m) => m.label.classList.contains('you'))
    if (you && live && was?.room === live.room && String(was.collected) === String(live.collected)) {
      if (isSomewhere(live)) you.at = live.at as Vec
      draw()
    } else showSave()
  }
}

byId('reset').addEventListener('click', () => {
  if (!ROOMS[room]) return
  camera = start(ROOMS[room])
  moved()
})
byId<HTMLInputElement>('find').addEventListener('input', (e) => {
  const words = (e.currentTarget as HTMLInputElement).value.toLowerCase().split(/\s+/)
  let any = false
  for (const section of document.querySelectorAll<HTMLElement>('#rooms-list section')) {
    const area = section.querySelector('h2')?.textContent ?? ''
    let some = false
    for (const li of section.querySelectorAll('li')) {
      const text = `${area} ${li.textContent}`.toLowerCase()
      li.hidden = !words.every((w) => text.includes(w))
      some ||= !li.hidden
    }
    section.hidden = !some
    any ||= some
  }
  byId('none').hidden = any
})

// A graphics card that drops the page (asleep, or short of memory) loses everything on it; the address has the view
canvas.addEventListener('webglcontextlost', (e) => e.preventDefault())
canvas.addEventListener('webglcontextrestored', () => location.reload())
window.addEventListener('hashchange', go)
const resized = new ResizeObserver(() => {
  findCovered()
  draw()
})
for (const el of [canvas, byId('rooms'), byId('here'), compass]) resized.observe(el)
// Names are measured, so once the game's font is there, with its Japanese half if that's the language
document.fonts.load('24px Grandia', document.documentElement.lang === 'ja' ? 'Aア' : 'A').finally(go)
