import { expect, it } from 'vitest'
import { environOf, isGame, parseLine, psEnvironOf } from '../scripts/live-game.ts'

const line = (at: number[], area: number, room: number, flags: Record<number, number> = {}, look = [0, 0, 0]) => {
  const bytes = Buffer.alloc(12 + 2 + 128 + 12 + 11)
  look.forEach((n, i) => {
    bytes.writeFloatLE(n, 142 + i * 4)
  })
  at.forEach((n, i) => {
    bytes.writeFloatLE(n, i * 4)
  })
  bytes[12] = room
  bytes[13] = area
  for (const [i, byte] of Object.entries(flags)) bytes[14 + Number(i)] = byte
  return bytes.toString('hex')
}

it("reads the reader's lines", () => {
  const found = parseLine(line([-134.5, 845.25, 4479.5], 0x2c, 0x10, { 6: 0x10, 125: 0x04 }))
  expect([found?.room, found?.at]).toEqual(['2C10', [-134.5, 845.25, 4479.5]])
  expect(found?.collected.flatMap((byte, i) => (byte ? [[i, byte]] : []))).toEqual([
    [6, 0x10],
    [125, 0x04],
  ])
  expect(found?.collected).toHaveLength(128)
  // After those, each enemy. None in a town, and not half of one
  expect(found?.enemies).toEqual([])
  const enemies = Buffer.alloc(24)
  ;[-1525.4, 450, -4837, 41, 450, -3668].forEach((n, i) => {
    enemies.writeFloatLE(n, i * 4)
  })
  const some = line([1, 2, 3], 0x60, 0x10) + enemies.toString('hex')
  expect(parseLine(some)?.enemies).toEqual([
    [-1525, 450, -4837],
    [41, 450, -3668],
  ])
  expect(parseLine(some.slice(0, -8))).toBeUndefined()
  // The camera's turn, as camera.ts has it: these are the game's own, turned 0x951
  expect(found).not.toHaveProperty('turn')
  const { turn } = parseLine(line([1, 2, 3], 0x60, 0, {}, [-0.1922, -0.5299, -0.826])) ?? {}
  expect(turn).toBeCloseTo((-0x951 / 0x8000) * Math.PI, 3)
  // The compass, set to the third of three with the second left out. None in a room where it has none
  expect(found).not.toHaveProperty('compass')
  const compass = Buffer.from(line([1, 2, 3], 0xa0, 0x10), 'hex')
  compass.set([2, 0x40, 3, 0, 1, 4, 9, 9], 154)
  expect(parseLine(compass.toString('hex'))?.compass).toEqual({ set: 2, places: [0, null, 4] })
  // In a battle, or while a room loads
  for (const at of [
    [0, 0, 0],
    [Number.NaN, 1, 2],
  ])
    expect(parseLine(line(at, 0x2c, 0x10))?.at).toEqual([Number.NaN, Number.NaN, Number.NaN])
  // On the title screen, or not a line of it at all
  for (const bad of [line([1, 2, 3], 0, 0), '! no grandia2.exe in this Wine session', '', '00'])
    expect(parseLine(bad)).toBeUndefined()
})

it('knows the game from what started it', () => {
  expect(isGame('S:\\steamapps\\common\\Grandia II Anniversary Edition\\grandia2.exe ')).toBe(true)
  expect(isGame('Z:\\home\\me\\Games\\Grandia2.exe')).toBe(true)
  for (const other of [
    'c:\\windows\\system32\\steam.exe /Users/me/Steam/Grandia II Anniversary Edition/grandia2.exe',
    '/bin/sh ./run waitforexitandrun /Users/me/Steam/grandia2.exe',
    'S:\\Grandia II Anniversary Edition\\Grandia2Launcher.exe',
  ])
    expect(isGame(other), other).toBe(false)
})

it("takes only the Wine session's settings from a process's environment", () => {
  const settings = {
    WINEPREFIX: '/Users/me/Application Support/Steam/compatdata/330390/pfx',
    WINEDLLOVERRIDES: 'a=n,b;steamclient=n',
    CX_ROOT: '/Users/me/CrossOver App',
  }
  const all = { HOME: '/Users/me', ...settings, SteamAppToken: 'secret', EMPTY: '' }
  const pairs = Object.entries(all).map(([k, v]) => `${k}=${v}`)
  expect(environOf(`${pairs.join('\0')}\0`)).toEqual(settings)
  expect(psEnvironOf(`/Applications/My App/bin/wineserver-arm64 ${pairs.join(' ')}\n`)).toEqual(settings)
})
