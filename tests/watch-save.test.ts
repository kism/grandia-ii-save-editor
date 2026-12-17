import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { load, writeName } from '../src/save.ts'
import { vms } from './fixture.ts'

const delay = (ms: number) => new Promise((done) => setTimeout(done, ms))

describe('save watcher', () => {
  it('snapshots one stable changed version, not an intermediate write', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'save-watch-'))
    const savePath = join(dir, 'GRANDIA2_002.VMS')
    const snapshots = join(dir, 'save-history')
    const script = fileURLToPath(new URL('../scripts/watch-save.ts', import.meta.url))
    mkdirSync(snapshots)
    writeFileSync(join(snapshots, 'GRANDIA2_002_000009_previous.VMS'), 'previous snapshot')
    writeFileSync(savePath, vms())
    const watcher = spawn(process.execPath, [script, savePath], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] })

    try {
      await Promise.race([
        once(watcher.stdout, 'data'),
        once(watcher, 'exit').then(() => {
          throw new Error('watcher exited before starting')
        }),
      ])
      expect(readdirSync(snapshots)).toEqual(['GRANDIA2_002_000009_previous.VMS'])

      const partial = vms()
      writeName(load(partial), 'Partial')
      writeFileSync(savePath, partial)
      await delay(350)
      const complete = vms()
      writeName(load(complete), 'Carbo Inn 10')
      writeFileSync(savePath, complete)

      const deadline = Date.now() + 5000
      let files = readdirSync(snapshots).sort()
      while (files.length < 2 && Date.now() < deadline) {
        await delay(50)
        files = readdirSync(snapshots).sort()
      }
      expect(files).toHaveLength(2)
      expect(basename(files[1])).toMatch(/^GRANDIA2_002_000010_Carbo-Inn-10_\d{4}-\d{2}-\d{2}T/)
      expect(Buffer.compare(readFileSync(join(snapshots, files[1])), Buffer.from(complete))).toBe(0)

      const next = vms()
      writeName(load(next), 'Rune Cave 2')
      writeFileSync(savePath, next)
      const secondDeadline = Date.now() + 5000
      let updated = readdirSync(snapshots).sort()
      while (updated.length < 3 && Date.now() < secondDeadline) {
        await delay(50)
        updated = readdirSync(snapshots).sort()
      }
      expect(updated).toHaveLength(3)
      expect(updated[2]).toMatch(/^GRANDIA2_002_000011_Rune-Cave-2_\d{4}-\d{2}-\d{2}T/)
    } finally {
      if (watcher.exitCode === null && watcher.signalCode === null) {
        watcher.kill('SIGTERM')
        await once(watcher, 'exit')
      }
      rmSync(dir, { recursive: true, force: true })
    }
  }, 15000)

  it('on start, snapshots a save that differs from the last snapshot, or appears later, but not a duplicate', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'save-watch-'))
    const savePath = join(dir, 'GRANDIA2_000.VMS')
    const snapshots = join(dir, 'save-history')
    const script = fileURLToPath(new URL('../scripts/watch-save.ts', import.meta.url))
    const run = async (until: (files: string[]) => boolean, during?: () => void) => {
      const watcher = spawn(process.execPath, [script, savePath], { cwd: dir, stdio: 'ignore' })
      try {
        during?.()
        const deadline = Date.now() + 3000
        while (Date.now() < deadline && !until(readdirSync(dir).includes('save-history') ? readdirSync(snapshots) : []))
          await delay(50)
      } finally {
        watcher.kill('SIGTERM')
        await once(watcher, 'exit')
      }
      return readdirSync(snapshots).sort()
    }

    try {
      // A new game: no save until the first one, and no history
      let files = await run(
        (f) => f.length > 0,
        () => setTimeout(() => writeFileSync(savePath, vms()), 300),
      )
      expect(files).toHaveLength(1)
      expect(files[0]).toMatch(/^GRANDIA2_000_000001_/)

      // Unchanged since the last snapshot: nothing new
      const quiet = Date.now() + 1800
      files = await run(() => Date.now() > quiet)
      expect(files).toHaveLength(1)

      // Saved while not watching: kept on start
      const changed = vms()
      writeName(load(changed), 'Carbo Inn 10')
      writeFileSync(savePath, changed)
      files = await run((f) => f.length > 1)
      expect(files).toHaveLength(2)
      expect(files[1]).toMatch(/^GRANDIA2_000_000002_Carbo-Inn-10_/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 15000)
})
