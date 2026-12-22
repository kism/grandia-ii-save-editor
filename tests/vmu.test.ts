import { existsSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { swapWords } from '../src/save'
import { addFile, extract, freeBlocks, importDci, list, replace } from '../src/vmu'
import { emptyVmu, vms } from './fixture'

// emptyVmu plus file GRANDIA2 in blocks 10 -> 3 (not contiguous)
function image() {
  const img = emptyVmu()
  const fat = 254 * 512
  img.set([3, 0], fat + 10 * 2)
  img.set([0xfa, 0xff], fat + 3 * 2)
  const dir = 253 * 512
  img[dir] = 0x33
  img[dir + 2] = 10
  img.set(new TextEncoder().encode('GRANDIA2'), dir + 4)
  img[dir + 0x18] = 2
  img.fill(1, 10 * 512, 11 * 512)
  img.fill(2, 3 * 512, 4 * 512)
  return img
}

it('lists, extracts along the FAT chain, and replaces in place', () => {
  const img = image()
  expect(list(img)).toEqual([{ name: 'GRANDIA2', firstBlock: 10, blocks: 2 }])
  const file = extract(img, 'GRANDIA2')
  expect([file[0], file[511], file[512], file[1023]]).toEqual([1, 1, 2, 2])
  file[600] = 9
  replace(img, 'GRANDIA2', file)
  expect(img[3 * 512 + 88]).toBe(9)
  expect(extract(img, 'GRANDIA2')).toEqual(file)
  expect(() => replace(img, 'GRANDIA2', new Uint8Array(512))).toThrow()
})

it('imports a .dci: new directory entry, top-down blocks, 4-byte words un-reversed', () => {
  const img = image()
  const dci = new Uint8Array(32 + 2 * 512)
  dci[0] = 0x33
  dci.set(new TextEncoder().encode('OTHER'), 4)
  dci[0x18] = 2
  dci.set([4, 3, 2, 1], 32)
  dci.set([8, 7, 6, 5], 32 + 512)
  expect(importDci(img, dci)).toBe('OTHER')
  expect(list(img)[1]).toEqual({ name: 'OTHER', firstBlock: 199, blocks: 2 })
  const file = extract(img, 'OTHER')
  expect([...file.subarray(0, 4)]).toEqual([1, 2, 3, 4])
  expect([...file.subarray(512, 516)]).toEqual([5, 6, 7, 8])
  expect(() => importDci(img, dci)).toThrow(/already/)
  const vmi = new Uint8Array(108)
  vmi.set(new TextEncoder().encode('GRNDIA2A'), 0x50)
  expect(() => importDci(img, vmi)).toThrow(/GRNDIA2A\.VMS/)
})

it('adds a file as the BIOS would: from the top of free space down, with its directory entry and time in BCD', () => {
  const img = emptyVmu()
  expect(freeBlocks(img)).toBe(200)
  addFile(img, 'GRANDIA2_009', vms(), new Date(2026, 11, 19, 9, 22, 4))
  expect(list(img)).toEqual([{ name: 'GRANDIA2_009', firstBlock: 199, blocks: 9 }])
  expect(freeBlocks(img)).toBe(191)
  expect(extract(img, 'GRANDIA2_009')).toEqual(vms())
  const entry = img.subarray(253 * 512, 253 * 512 + 32)
  // Saturday: weekday 5, counting from Monday
  expect([...entry.subarray(0x10, 0x18)]).toEqual([0x20, 0x26, 0x12, 0x19, 0x09, 0x22, 0x04, 0x05])
  expect(() => addFile(img, 'GRANDIA2_009', vms())).toThrow(/already/)
})

// A card the game saved a new save to (slot 10, GRANDIA2_009) and the same card just before (gitignored dump/, so
// only where it is): adding that save's file with the game's directory entry rebuilds the game's card exactly
const before = 'dump/vmu_save_A1.bin'
const after = 'dump/vmu_save_A1.bin_112-200blocks-save-in-slot-10'
it.skipIf(!existsSync(before) || !existsSync(after))('adds a file exactly as the game did', () => {
  const game = new Uint8Array(readFileSync(after))
  const img = new Uint8Array(readFileSync(before))
  const entry = list(game).find((e) => e.name === 'GRANDIA2_009')
  expect(entry).toBeDefined()
  const at = game.findIndex((_, i) => i % 32 === 0 && i >= 241 * 512 && game[i] === 0x33 && game[i + 15] === 0x39)
  const file = extract(game, 'GRANDIA2_009')
  const dci = new Uint8Array(32 + file.length)
  dci.set(game.subarray(at, at + 32))
  dci.set(swapWords(file), 32)
  importDci(img, dci)
  expect(img).toEqual(game)
  // and addFile writes the same entry, given the game's time
  const ours = new Uint8Array(readFileSync(before))
  addFile(ours, 'GRANDIA2_009', file, new Date(2026, 11, 19, 9, 22, 4))
  expect(ours).toEqual(game)
  expect(freeBlocks(game)).toBe(112) // as the game's save menu said: 112/200 blocks
})
