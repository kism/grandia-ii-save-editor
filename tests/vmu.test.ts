import { expect, it } from 'vitest'
import { extract, importDci, list, replace } from '../scripts/vmu'

// Minimal VMU: FAT at 254, one directory block at 253, file GRANDIA2 in blocks 10 -> 3 (not contiguous).
function image() {
  const img = new Uint8Array(256 * 512)
  const root = 255 * 512
  img[root + 0x46] = 254
  img[root + 0x4a] = 253
  img[root + 0x4c] = 1
  img[root + 0x50] = 200
  const fat = 254 * 512
  img.fill(0xff, fat, fat + 512)
  for (let b = 0; b < 200; b++) img.set([0xfc, 0xff], fat + b * 2)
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
