import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { fillViewer, MODELS, roomList } from '../scripts/viewer-page'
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
  wayTo,
} from '../src/camera'
import flags from '../src/flags.json' with { type: 'json' }
import { parseGlb, unzip } from '../src/glb'
import { FLAG_BYTES } from '../src/pickups'
import roomNames from '../src/room-names.json' with { type: 'json' }

const rooms = Object.entries(MODELS)
const read = async (key: string) => unzip(new Uint8Array(readFileSync(`public/room-models/${key}.glb.gz`)))

it('has a model for every room, and none to spare', () => {
  for (const [, { model }] of rooms) expect(existsSync(`public/room-models/${model}.glb.gz`), model).toBe(true)
  expect(readdirSync('public/room-models')).toHaveLength(new Set(rooms.map(([, m]) => m.model)).size)
})

it('lists every room, each name once, a twin as the one it is the same as', () => {
  const listed = roomList().flatMap((a) => a.rooms)
  expect(new Set(listed.map((r) => r.key)).size).toBe(listed.length)
  for (const { area, rooms } of roomList()) expect(new Set(rooms.map((r) => r.name)).size, area).toBe(rooms.length)
  const models = new Set(listed.map((r) => MODELS[r.key].model))
  for (const [key, { model }] of rooms) expect(models.has(model), key).toBe(true)
  // A town's copy for later scenes is under the town, though its first room is a cutscene's
  expect(roomList().find((a) => a.rooms.some((r) => r.key === 'D802'))?.area).toBe('Mirumu Village')
  expect(fillViewer('<!--maps:rooms-->')).toContain('<a href="#2000">CARBO VILLAGE</a>')
})

const names = roomNames as Record<string, string>
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

it('leads only to named rooms', () => {
  for (const [key, { exits }] of rooms) for (const { to } of exits) expect(names[to], `${key} to ${to}`).toBeDefined()
})

it('has the compass point to named rooms, by the exit there, or to somewhere in the room', () => {
  const at = (key: string) => MODELS[key].compass?.map((p) => (p?.to ? names[p.to] : p?.name))
  for (const [key, { compass = [] }] of rooms)
    for (const { to } of compass.filter((p) => p !== null)) if (to) expect(names[to], `${key} to ${to}`).toBeDefined()
  expect(at('2000')).toEqual(['CARBO INN', 'CARBO GENERAL STORE', 'WORLD MAP', 'CARBO, CHURCH OF GRANAS'])
  // The script says the 2nd floor for both
  expect(at('2811')).toEqual(['GARMIA TOWER', 'Garmia Tower, 2nd Floor'])
  // Its boss
  expect(at('28F1')).toEqual(['GARMIA TOWER, 3RD FLOOR', 'FORWARD'])
  // One the game never shows keeps its number
  expect(at('3C00')?.[0]).toBeUndefined()
  expect(at('3C00')).toHaveLength(7)
  // Carbo is drawn with north at the bottom
  expect([MODELS['2000'].north, MODELS.A010.north]).toEqual([180, undefined])
})

it("translates what the game's compass calls places without a name", async () => {
  const called = new Set(rooms.flatMap(([, { compass = [] }]) => compass.flatMap((p) => p?.name ?? [])))
  expect(called.size).toBeGreaterThan(5)
  for (const lang of ['fr', 'de', 'ja']) {
    const { default: ui } = await import(`../src/i18n/ui-${lang}.ts`)
    for (const name of called) expect(ui[name], `${name} in ${lang}`).toBeTruthy()
  }
})

it('points the compass from what is looked at, or the player, turned with the view', () => {
  const way = (...args: Parameters<typeof wayTo>) => {
    const turn = (wayTo(...args).turn * 180) / Math.PI
    return Math.round(((turn % 360) + 360) % 360)
  }
  // Over the middle, looking north: the camera is south of it, but the middle is where it points from
  const over = overview([0, 0, 0], 1000)
  expect(way(over, [0, 0, -500])).toBe(0)
  expect(way(over, [500, 0, 0])).toBe(90)
  expect(way(over, [0, 0, 500])).toBe(180)
  // Facing east, north is to the left
  const east: Camera = { at: [0, 1000, 0], turn: Math.PI / 2, tilt: -Math.PI / 2 }
  expect(way(east, [0, 0, -500])).toBe(270)
  expect(way(east, [500, 0, 0], [1000, 0, 0])).toBe(180)
  // Level, or from under it, from the camera itself
  for (const tilt of [0, -0.001, 0.5]) expect(way({ at: [0, 100, 0], turn: 0, tilt }, [0, 0, 50])).toBe(180)
  expect(way({ at: [0, 0, 0], turn: 0, tilt: -1 }, [0, 100, 50])).toBe(180)
})

it("shrinks the compass's disc as its place gets near", () => {
  expect(wayTo(overview([0, 0, 0], 1000), [300, 0, 400], [0, 0, 0]).far).toBe(500)
  expect([0, 800, 1600, 7500, 20000].map((far) => discSize(far))).toEqual([0, 0.4, 0.8, 1, 1])
  // In a wide room it's gone from further off
  expect([0, 1000, 12000, 20000].map((far) => discSize(far, true))).toEqual([0, 0, 1, 1])
  expect(discSize(6500, true)).toBeCloseTo(0.65)
})

it('has the world maps, each with its places on the picture, and a way there from them and back', () => {
  const maps = rooms.filter(([, { name }]) => name)
  expect(maps.map(([key]) => key).sort()).toEqual(['1000', '1004', '1010', '1020', '1030', '1040'])
  expect(roomList()[0]).toMatchObject({ area: 'World Map', rooms: { length: 6 } })
  const area = (key: string) => key.slice(0, 2)
  for (const [key, { exits }] of maps)
    for (const { to, at } of exits) {
      expect(MODELS[to], `${key} to ${to}`).toBeDefined()
      expect(Math.abs(at[0]) < 1280 && Math.abs(at[2]) < 960, `${key} to ${to}`).toBe(true)
    }
  const back = rooms.flatMap(([key, { exits }]) =>
    exits.filter(({ to }) => MODELS[to]?.name).map(({ to }) => [area(key), area(to)] as const),
  )
  // By area, on any of the maps: Witt Forest is from before there's a map, Valmar's Body is flown to, the Mysterious
  // Fissure is Mirumu's, and D802 is a later Mirumu
  const lost = back.filter(([from]) => !maps.some(([, { exits }]) => exits.some(({ to }) => area(to) === from)))
  expect([...new Set(lost.map(([from]) => from))].sort()).toEqual(['50', '98', 'D0', 'D8'])
})

it('is told whether each pickup is collected: the last are far from the first', () => {
  const bits = rooms.flatMap(([, m]) => m.pickups.map(({ bit }) => bit))
  expect(Math.max(...bits)).toBe(1012)
  expect(Math.max(...bits) >> 3).toBeLessThan(FLAG_BYTES)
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

it('reads the models: whole triangles, of corners and pictures that are there', async () => {
  for (const key of ['2000', '2030', '5C01', '6400', '6C10']) {
    const { gltf, view } = parseGlb(await read(key))
    expect(gltf.images.length, key).toBeGreaterThan(0)
    for (const { bufferView } of gltf.images)
      expect(new TextDecoder().decode(view(bufferView).subarray(8, 12)), key).toBe('WEBP')
    for (const { attributes, indices, material } of gltf.meshes[0].primitives) {
      const { count, bufferView, componentType } = gltf.accessors[indices]
      const corners = gltf.accessors[attributes.POSITION].count
      const bytes = view(bufferView).slice()
      const index = componentType === 5123 ? new Uint16Array(bytes.buffer) : new Uint32Array(bytes.buffer)
      expect(count % 3, key).toBe(0)
      expect(Math.max(...index.subarray(0, 50_000)), key).toBeLessThan(corners)
      const texture = gltf.materials[material].pbrMetallicRoughness.baseColorTexture?.index ?? 0
      expect(gltf.textures[texture], key).toBeDefined()
    }
  }
})

it('keeps a path apart from the ground it lies on, or they flicker', async () => {
  const { gltf, view } = parseGlb(await read('4C00'))
  const heights = gltf.meshes[0].primitives.flatMap(({ attributes }) => {
    const { bufferView, count } = gltf.accessors[attributes.POSITION]
    const [bytes, stride] = [view(bufferView), gltf.bufferViews[bufferView].byteStride ?? 0]
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    return Array.from({ length: count }, (_, i) => v.getFloat32(i * stride + 4, true))
  })
  // Mirumu's: the ground at 0, its paths a tenth of a unit up
  expect(heights).toContain(0)
  expect(heights.some((y) => y > 0.05 && y < 0.15)).toBe(true)
})

it('knows which of two surfaces at the same height is in front, or they flicker', async () => {
  const { gltf } = parseGlb(await read('3C00'))
  // Liligue's metal roofs are there twice, and the ones with the light baked in are drawn later
  const front = gltf.materials.filter((m) => m.extras?.layer === 1)
  expect(front.some((m) => m.extensions?.KHR_materials_unlit)).toBe(true)
})

it('has every sky it names', () => {
  const skies = rooms.flatMap(([, { sky }]) => sky ?? [])
  expect(new Set(skies.map((n) => `${n}.webp`))).toEqual(new Set(readdirSync('public/skies')))
})

it('refuses half a model', async () => {
  const file = await read('2030')
  expect(() => parseGlb(file.slice(0, -10))).toThrow('Not a whole .glb file')
  expect(() => parseGlb(new TextEncoder().encode('version https://git-lfs.github.com/spec/v1'))).toThrow()
})

it('looks at the middle of what the list of rooms leaves', () => {
  const camera: Camera = { at: [10, 20, 30], turn: 0.7, tilt: -0.4 }
  const place = [120, -60, -200] as [number, number, number]
  const beside = project(matrix(camera, 1.5), place)
  const over = project(matrix(camera, 1.5, 0.25), place)
  expect(over?.x).toBeCloseTo(0.25 + 0.75 * (beside?.x ?? 0))
  expect(over?.y).toBeCloseTo(beside?.y ?? 0)
  expect(over?.far).toBeCloseTo(beside?.far ?? 0)
})

it('turns about a place, which stays where it is on the screen and as far off', () => {
  const camera: Camera = { at: [10, 20, 30], turn: 0.7, tilt: -0.4 }
  const place = [120, -60, -200] as [number, number, number]
  const was = project(matrix(camera, 1.5), place)
  turnAbout(camera, place, -2, -1.1)
  expect([camera.turn, camera.tilt]).toEqual([-2, -1.1])
  const now = project(matrix(camera, 1.5), place)
  for (const k of ['x', 'y', 'far'] as const) expect(now?.[k]).toBeCloseTo(was?.[k] as number, 6)
})

it('puts what the camera looks at in the middle, right to the right and up at the top', () => {
  const camera: Camera = { at: [10, 20, 30], turn: 0.7, tilt: -0.4 }
  const { right, up, ahead } = axes(camera)
  const at = (r: number, u: number) =>
    project(
      matrix(camera, 1.5),
      [0, 1, 2].map((i) => camera.at[i] + 100 * ahead[i] + r * right[i] + u * up[i]) as never,
    )
  expect(at(0, 0)).toMatchObject({ x: expect.closeTo(0.5), y: expect.closeTo(0.5), far: expect.closeTo(100) })
  expect(at(10, 0)?.x).toBeGreaterThan(0.5)
  expect(at(0, 10)?.y).toBeLessThan(0.5)
  expect(project(matrix(camera, 1.5), [10, 20, 30].map((v, i) => v - 100 * ahead[i]) as never)).toBeUndefined()
})

it('starts a room with all of what matters in it on the screen, wide or tall', () => {
  for (const [key, room] of rooms) {
    const [x, y, z, reach] = (room as unknown as { view: number[] }).view
    for (const aspect of [0.5, 2]) {
      const m = matrix(overview([x, y, z], reach), aspect)
      for (const [dx, dz] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ]) {
        const on = project(m, [x + dx * reach, y, z + dz * reach])
        expect(on && Math.min(on.x, on.y, 1 - on.x, 1 - on.y), key).toBeGreaterThan(0)
      }
    }
  }
})

it('keeps the view in the address', () => {
  const camera: Camera = { at: [1, 2, 3], turn: 0, tilt: 0 }
  look(camera, 1, -9)
  expect(camera.tilt).toBe(-Math.PI / 2) // no further than straight down
  look(camera, 0, 1)
  move(camera, 5, 6, 7)
  const { room, camera: back } = fromHash(toHash('2000', camera))
  expect(room).toBe('2000')
  expect(toHash('2000', back as Camera)).toBe(toHash('2000', camera))
  expect(fromHash('#2c00')).toEqual({ room: '2C00' })
  expect(fromHash('#2C00;1,2')).toEqual({ room: '2C00' })
  expect(fromHash('')).toEqual({ room: '' })
})

it('slides and zooms a world map as a web map does, never turning it or losing it', () => {
  const [w, h] = [800, 600]
  // What's on the picture under a place on the screen, in pixels from its middle
  const under = ({ at }: Camera, [x, y]: number[]) => {
    const pixel = (2 * Math.tan(Math.PI / 6) * at[1]) / h
    return [at[0] + x * pixel, 0, at[2] + y * pixel] as [number, number, number]
  }
  const on = (camera: Camera, place: [number, number, number]) => {
    const p = project(matrix(camera, w / h), place) ?? { x: Number.NaN, y: Number.NaN }
    return [(p.x - 0.5) * w, (p.y - 0.5) * h]
  }
  const close = (a: number[], b: number[]) => a.forEach((n, i) => void expect(n).toBeCloseTo(b[i], 3))
  const camera = overview([0, 0, 0], 1280, -Math.PI / 2)
  const spot = under(camera, [100, -50])
  close(on(camera, spot), [100, -50])
  // The wheel leaves what's under the pointer there, and a drag takes it along
  slide(camera, 1280, h, [0, 0], 0.5, [100, -50])
  close(on(camera, spot), [100, -50])
  slide(camera, 1280, h, [30, 20])
  close(on(camera, spot), [130, -30])
  // A turned view from an address is put straight; however far it goes, some of the picture is in the middle
  look(camera, 1, 1)
  slide(camera, 1280, h, [-1e6, 1e6], 1e-6)
  expect(camera).toEqual({ at: [1280, 400, -960], turn: 0, tilt: -Math.PI / 2 })
  slide(camera, 1280, h, [0, 0], 1e6)
  expect(camera.at[1]).toBeCloseTo(overview([0, 0, 0], 1280, -Math.PI / 2).at[1])
})
