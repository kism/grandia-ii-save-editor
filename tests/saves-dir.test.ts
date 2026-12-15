import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { listSaves, savePath, stamp } from '../scripts/saves-dir.ts'

describe('SAVES folder (dev server)', () => {
  it('only reaches the saves listed in the folder', () => {
    const dir = mkdtempSync(join(tmpdir(), 'saves-'))
    for (const f of ['GRANDIA2_000.VMS', 'GRANDIA2_000.VMS.2026-12-15T17-32-05.bak', 'notes.txt'])
      writeFileSync(join(dir, f), '')
    expect(listSaves(dir)).toEqual(['GRANDIA2_000.VMS'])
    expect(savePath(dir, 'GRANDIA2_000.VMS')).toBe(join(dir, 'GRANDIA2_000.VMS'))
    for (const bad of [
      'GRANDIA2_000.VMS.2026-12-15T17-32-05.bak',
      'notes.txt',
      '../package.json',
      join(dir, 'GRANDIA2_000.VMS'),
      '',
    ])
      expect(savePath(dir, bad)).toBeUndefined()
  })

  it('stamps backups with the local time, without a zone or colons', () => {
    expect(stamp(new Date(2026, 0, 5, 7, 8, 9))).toBe('2026-01-05T07-08-09')
  })
})
