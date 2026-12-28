// Dev server only: where the player is in the PC version running on this computer, for /maps to follow. Nothing outside
// Wine can read the game's memory on macOS, so scripts/game-reader/ runs beside it, in the same Wine session, and prints
// what it finds. This starts it, only while a /maps page is open and the game is running, and passes that on at /__game as
// server-sent events: a pickups.ts Progress each time something changes, or null without a game
import { execFile, spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, readlinkSync } from 'node:fs'
import type { ServerResponse } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import type { Plugin } from 'vite'
import { FLAG_BYTES, type Progress, roomKey } from '../src/pickups.ts'

const READER = resolve(import.meta.dirname, 'game-reader/game-reader.exe')
const LOOK_MS = 3000
const COMPASS = 12 + 2 + FLAG_BYTES + 12
const LINE_BYTES = COMPASS + 3 + 8

// A line from the reader: hex of X, Y and Z as floats, room, area, the flags, the way the camera looks, the compass's
// places (which it's set to, a bit for each left out, how many, and their numbers) and each enemy's X, Y and Z. Undefined with no save open in the game (its title screen), or for anything else. at isn't numbers while the player is nowhere (a battle, a loading screen)
export const parseLine = (line: string): Progress | undefined => {
  const bytes = Buffer.from(/^[0-9a-f]+$/.test(line) ? line : '', 'hex')
  if (bytes.length < LINE_BYTES || (bytes.length - LINE_BYTES) % 12) return
  const place = (from: number) => [0, 4, 8].map((i) => bytes.readFloatLE(from + i))
  const [room, area] = [bytes[12], bytes[13]]
  if (!room && !area) return
  const at = place(0)
  const [x, y, z] = place(14 + FLAG_BYTES)
  const enemies = Array.from({ length: (bytes.length - LINE_BYTES) / 12 }, (_, i) => place(LINE_BYTES + i * 12))
  const [set, leftOut, count] = bytes.subarray(COMPASS)
  const places = [...bytes.subarray(COMPASS + 3, LINE_BYTES)].slice(0, count)
  const nowhere = !at.every(Number.isFinite) || at.every((n) => n === 0)
  return {
    name: '',
    room: roomKey(area, room),
    at: nowhere ? [Number.NaN, Number.NaN, Number.NaN] : at,
    collected: [...bytes.subarray(14, 14 + FLAG_BYTES)],
    enemies: enemies.map((e) => e.map(Math.round)),
    ...(set < places.length && { compass: { set, places: places.map((n, i) => (leftOut & (0x80 >> i) ? null : n)) } }),
    ...(Math.abs(Math.hypot(x, y, z) - 1) < 0.01 && {
      turn: Math.atan2(x, -z),
    }),
  }
}

// A process's name as Windows has it, S:\...\grandia2.exe: not the Steam or Proton that started it, which name it by path
export const isGame = (command: string) => /^[a-z]:\\([^:]*\\)?grandia2\.exe\s*$/i.test(command)

// What a program needs to join the game's Wine session, from the environment of something in it. The rest of that is
// Steam's, and none of our business
const WANTED = /^(WINE|CX_|STEAM_COMPAT_|LD_LIBRARY_PATH$)/
const wanted = (all: [string, string][]) => Object.fromEntries(all.filter(([name]) => WANTED.test(name)))
// as Linux has it in /proc/<pid>/environ
export const environOf = (text: string) =>
  wanted(
    text
      .split('\0')
      .filter((v) => v.includes('='))
      .map((v) => [v.slice(0, v.indexOf('=')), v.slice(v.indexOf('=') + 1)]),
  )
// and as macOS's ps -E does, after the command and with only spaces between, which values have too
export const psEnvironOf = (text: string) =>
  wanted(
    [...text.trim().matchAll(/(?:^| )([A-Za-z_]\w*)=(.*?)(?= [A-Za-z_]\w*=|$)/gs)].map(([, name, value]) => [
      name,
      value,
    ]),
  )

type Session = { pid: string; loader: string; env: Record<string, string> }
const run = async (command: string, ...args: string[]) =>
  (await promisify(execFile)(command, args, { maxBuffer: 1 << 26 }).catch(() => ({ stdout: '' }))).stdout

const onMac = async (): Promise<Session | undefined> => {
  const processes = (await run('ps', '-axo', 'pid=,command='))
    .split('\n')
    .map((l) => /^\s*(\d+) (.*)$/.exec(l) ?? [])
    .map(([, pid = '', command = '']) => ({ pid, command }))
  const pid = processes.find((p) => isGame(p.command))?.pid
  if (!pid) return
  const files = await run('lsof', '-a', '-p', pid, '-d', 'txt', '-Fn')
  const loader = files.split('\n').find((l) => /^n.*\/wine(64)?$/.test(l))
  // Wine rewrites the game's own environment, but not its server's. With more than one session, the one Steam started it in
  const servers = await Promise.all(
    processes
      .filter((p) => /\/wineserver[^/ ]*( |$)/.test(p.command))
      .map(async (p) => psEnvironOf(await run('ps', 'eww', '-o', 'command=', '-p', p.pid))),
  )
  const env = servers.find((e) => /Grandia II/.test(e.STEAM_COMPAT_INSTALL_PATH)) ?? servers.find((e) => e.WINEPREFIX)
  return loader && env ? { pid, loader: loader.slice(1), env } : undefined
}

const onLinux = async (): Promise<Session | undefined> => {
  for (const pid of readdirSync('/proc').filter((f) => /^\d+$/.test(f)))
    try {
      if (!isGame(readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0')[0])) continue
      const env = environOf(readFileSync(`/proc/${pid}/environ`, 'utf8'))
      // Proton's wine64-preloader or wine-preloader: the loader is beside it
      const bin = dirname(readlinkSync(`/proc/${pid}/exe`))
      const loader = ['wine64', 'wine'].map((f) => join(bin, f)).find((f) => existsSync(f))
      return loader ? { pid, loader, env } : undefined
    } catch {
      // Gone since, or someone else's
    }
}

export const liveGame = (): Plugin => ({
  name: 'live-game',
  apply: 'serve',
  configureServer(server) {
    const pages = new Set<ServerResponse>()
    let last = 'null'
    const tell = (found: Progress | null) => {
      const text = JSON.stringify(found)
      if (text === last) return
      last = text
      for (const page of pages) page.write(`data: ${text}\n\n`)
    }

    let reader: ReturnType<typeof spawn> | undefined
    let refused = '' // the game it couldn't read, which it won't be able to next time either
    let looking = false
    const lookForGame = async () => {
      if (looking || reader || !pages.size) return
      looking = true
      const session = await (process.platform === 'darwin' ? onMac() : onLinux()).catch(() => undefined)
      looking = false
      if (!session || session.pid === refused || !pages.size) return
      const { HOME = '', PATH = '', USER = '', TMPDIR = '/tmp' } = process.env
      const child = spawn(session.loader, [READER], {
        env: { HOME, PATH, USER, TMPDIR, ...session.env, WINEDEBUG: '-all' },
        stdio: ['ignore', 'pipe', 'ignore'],
      })
      reader = child
      const refuse = (why: string) => {
        refused = session.pid
        server.config.logger.warn(`Found the game, but can't follow it: ${why}`, { timestamp: true })
      }
      let heard = false
      createInterface({ input: child.stdout }).on('line', (line) => {
        if (line.startsWith('! ')) refuse(line.slice(2))
        else if (!heard) server.config.logger.info('Following the game on /maps', { timestamp: true })
        heard = true
        tell(parseLine(line) ?? null)
      })
      child.on('error', (e) => refuse(e.message))
      child.on('close', () => {
        if (!heard && refused !== session.pid && pages.size) refuse(`${session.loader} ran nothing`)
        reader = undefined
        tell(null)
      })
    }
    const timer = setInterval(lookForGame, LOOK_MS)
    const stop = () => reader?.kill()
    server.httpServer?.on('close', () => {
      clearInterval(timer)
      stop()
    })

    server.middlewares.use('/__game', (_, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' })
      res.write(`data: ${last}\n\n`)
      pages.add(res)
      lookForGame()
      res.on('close', () => {
        pages.delete(res)
        if (!pages.size) stop()
      })
    })
  },
})
