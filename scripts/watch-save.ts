import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, extname, resolve } from 'node:path'
import { openFile } from '../src/file.ts'
import { load, readName } from '../src/save.ts'
import { stamp } from './saves-dir.ts'

const POLL_MS = 250
const STABLE_MS = 1000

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

// The highest-numbered snapshot of this save, if any
const latest = (savePath: string, historyDir: string) => {
  let best = { sequence: 0, file: '' }
  if (!existsSync(historyDir)) return best
  const prefix = `${basename(savePath, extname(savePath))}_`
  for (const file of readdirSync(historyDir)) {
    if (!file.startsWith(prefix)) continue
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

  const stop = () => {
    stopping = true
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  console.log(`Watching ${savePath}; snapshots go to ${historyDir}`)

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
        console.log(`Saved snapshot ${saved.path}`)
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
