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
})
