import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, extname, resolve } from 'node:path'
import { openFile } from '../src/file.ts'
import { load, readName } from '../src/save.ts'
import { gaps, reminders } from './reminders.ts'
import { stamp } from './saves-dir.ts'

const POLL_MS = 250
const STABLE_MS = 1000

// Each snapshot's time gets the next hue, a jump big enough to tell consecutive saves apart at a glance; 50 doesn't
// divide 360, so the hues drift round the whole wheel rather than repeating a few
const HUE_STEP = 50

// The time on a background of this hue, in the colours the terminal has (none when piped or NO_COLOR)
const stampHue = (hue: number) => {
  const time = ` ${new Date().toTimeString().slice(0, 8)} `
  const depth = process.stdout.hasColors?.(2 ** 24) ? 24 : process.stdout.hasColors?.(256) ? 8 : 0
  if (!depth) return time
  const channel = (n: number) => {
    const k = (n + hue / 60) % 6
    return Math.round(255 * (1 - Math.max(0, Math.min(k, 4 - k, 1))))
  }
  const [r, g, b] = [channel(5), channel(3), channel(1)]
  const fg = 0.299 * r + 0.587 * g + 0.114 * b > 128 ? 30 : 97
  const bg =
    depth === 24
      ? `48;2;${r};${g};${b}`
      : `48;5;${16 + 36 * Math.round(r / 51) + 6 * Math.round(g / 51) + Math.round(b / 51)}`
  return `\x1b[${bg};${fg}m${time}\x1b[0m`
}

const hasCode = (error: unknown, code: string) => error instanceof Error && 'code' in error && error.code === code

// A file the editor can't read (another game's save, a VMU without one) is still kept, just not named
const saveName = (bytes: Buffer) => {
  try {
    return (
      readName(load(openFile(new Uint8Array(bytes)).vms))
        .replace(/[^A-Za-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'unnamed'
    )
  } catch (error) {
    console.warn(`Can't read the save's name: ${error instanceof Error ? error.message : String(error)}`)
    return 'unreadable'
  }
}

// What can still be missed for good at this point in the story, and the party's empty slots (reminders.ts), after each snapshot and on start
const remind = (bytes: Uint8Array) => {
  let texts: string[] = []
  try {
    const view = load(openFile(new Uint8Array(bytes)).vms)
    texts = [...reminders(view), ...gaps(view)]
  } catch {
    // Not a save the editor can read: saveName has said so
  }
  for (const text of texts) console.log(process.stdout.hasColors?.() ? `\x1b[1;33m!! ${text}\x1b[0m` : `!! ${text}`)
}

// The highest-numbered snapshot of this save, if any
const latest = (savePath: string, historyDir: string) => {
  let best = { sequence: 0, file: '' }
  if (!existsSync(historyDir)) return best
  const prefix = `${basename(savePath, extname(savePath))}_`
  for (const file of readdirSync(historyDir)) {
    // Not the sidecar notes (<save>.md) beside a snapshot
    if (!file.startsWith(prefix) || extname(file) !== extname(savePath)) continue
    const number = Number(/^(\d+)_/.exec(file.slice(prefix.length))?.[1] ?? 0)
    if (number > best.sequence) best = { sequence: number, file: resolve(historyDir, file) }
  }
  return best
}

const snapshot = (savePath: string, historyDir: string, bytes: Buffer, sequence: number) => {
  const ext = extname(savePath)
  const stem = basename(savePath, ext)
  const name = saveName(bytes)
  const date = stamp()
  mkdirSync(historyDir, { recursive: true })
  for (let number = sequence; ; number++) {
    const path = resolve(historyDir, `${stem}_${String(number).padStart(6, '0')}_${name}_${date}${ext}`)
    try {
      writeFileSync(path, bytes, { flag: 'wx' })
      return { path, sequence: number }
    } catch (error) {
      if (!hasCode(error, 'EEXIST')) throw error
    }
  }
}

const watchSave = async (savePath: string) => {
  const historyDir = resolve('save-history')
  // Compare against the last snapshot, not the save as found, so a save made while not watching (or the first save of
  // a new game, which doesn't exist until then) is still kept
  const last = latest(savePath, historyDir)
  let baseline: Buffer<ArrayBufferLike> = last.file ? readFileSync(last.file) : Buffer.alloc(0)
  let sequence = last.sequence + 1
  let candidate: Buffer | undefined
  let candidateSince = 0
  let missing = false
  let stopping = false
  let hue = 0

  const stop = () => {
    stopping = true
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  console.log(`Watching ${savePath}; snapshots go to ${historyDir}`)
  if (last.file) remind(baseline)

  try {
    while (!stopping) {
      await new Promise((done) => setTimeout(done, POLL_MS))
      if (stopping) break

      let current: Buffer
      try {
        current = readFileSync(savePath)
      } catch (error) {
        if (!hasCode(error, 'ENOENT')) throw error
        if (!missing) console.warn(`Save temporarily unavailable; waiting for ${savePath}`)
        missing = true
        candidate = undefined
        continue
      }
      if (missing) console.log(`Save available again: ${savePath}`)
      missing = false

      if (current.equals(baseline)) {
        candidate = undefined
      } else if (!candidate?.equals(current)) {
        candidate = current
        candidateSince = Date.now()
      } else if (Date.now() - candidateSince >= STABLE_MS) {
        const saved = snapshot(savePath, historyDir, candidate, sequence)
        sequence = saved.sequence + 1
        baseline = candidate
        candidate = undefined
        console.log(`${stampHue(hue)} Saved snapshot ${saved.path}`)
        remind(baseline)
        hue = (hue + HUE_STEP) % 360
      }
    }
  } finally {
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
  }
}

if (import.meta.main) {
  const savePath = process.argv[2]
  if (!savePath || process.argv.length !== 3) {
    console.error('usage: node scripts/watch-save.ts <active-save-path>')
    process.exitCode = 1
  } else {
    try {
      await watchSave(resolve(savePath))
    } catch (error) {
      console.error(`error: ${error instanceof Error ? error.message : String(error)}`)
      process.exitCode = 1
    }
  }
}
