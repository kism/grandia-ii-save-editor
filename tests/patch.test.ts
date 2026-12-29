import { existsSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { applyEdits, EDITS, ORIGINAL, PATCHED, patch, SIZE, sha256 } from '../src/patch'

test('the edits change their four bytes and nothing else, and only where the expected ones are', async () => {
  const fake = new Uint8Array(SIZE)
  expect(() => applyEdits(fake)).toThrow('Unexpected bytes at 0x14e')
  for (const { at, from } of EDITS) fake.set(from, at)
  const out = applyEdits(fake)
  const changed = [...out.keys()].filter((i) => out[i] !== fake[i])
  expect(changed).toEqual([0x14e, 0x24c54c, 0x24c7f5, 0x24c7f6])
  await expect(patch(fake)).rejects.toThrow('Not the grandia2.exe')
})

test('/patch gives the hashes and offsets the patch uses', () => {
  const html = readFileSync('patch.html', 'utf8')
  expect(html).toContain(`Original: <code>${ORIGINAL}<`)
  expect(html).toContain(`Patched: <code>${PATCHED}<`)
  for (const { at } of EDITS) expect(html).toContain(`at 0x${at.toString(16).toUpperCase()})`)
})

// The game's own, which isn't in the repository
const GAME_EXE = 'dump/grandia2-8485014.exe'
test.skipIf(!existsSync(GAME_EXE))('the real grandia2.exe patches to the one tried in the game', async () => {
  const exe = new Uint8Array(readFileSync(GAME_EXE))
  expect(await sha256(exe)).toBe(ORIGINAL)
  expect(await sha256(await patch(exe))).toBe(PATCHED)
})
