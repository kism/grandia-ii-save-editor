// Read and patch files inside a raw 128 KB Dreamcast VMU image (Flycast's vmu_save_A1.bin). The editor opens a whole
// card through this (file.ts), and scripts/vmu.ts is a CLI over it.
// ponytail: replace rewrites a file in place at the same size; importDci and addFile add a data file, not a mini-game
// (0xCC).
// Errors the editor can show go through t(); the rest only the CLI reaches
import { DCI_HEADER, isDci, swapWords } from './save.ts'
import { t } from './strings.ts'

export const BLOCK = 512
export const VMU_SIZE = 256 * BLOCK
const ROOT = 255
const END = 0xfffa

type Entry = { name: string; firstBlock: number; blocks: number }

const u16 = (img: Uint8Array, at: number) => img[at] | (img[at + 1] << 8)

const nameAt = (bytes: Uint8Array, at: number) =>
  new TextDecoder().decode(bytes.subarray(at + 4, at + 16)).replace(/[\0 ]+$/, '')

// Offsets of every 32-byte directory slot, used or not.
function slots(img: Uint8Array): number[] {
  if (img.length !== VMU_SIZE) throw new Error(`Not a VMU image (${img.length} bytes, expected ${VMU_SIZE})`)
  const dirBlock = u16(img, ROOT * BLOCK + 0x4a)
  const dirSize = u16(img, ROOT * BLOCK + 0x4c)
  const out: number[] = []
  for (let b = 0; b < dirSize; b++) {
    for (let at = (dirBlock - b) * BLOCK; at < (dirBlock - b + 1) * BLOCK; at += DCI_HEADER) out.push(at)
  }
  return out
}

export function list(img: Uint8Array): Entry[] {
  return slots(img)
    .filter((at) => img[at] === 0x33 || img[at] === 0xcc)
    .map((at) => ({ name: nameAt(img, at), firstBlock: u16(img, at + 2), blocks: u16(img, at + 0x18) }))
}

// A .dci is the file's 32-byte directory entry, then its blocks with every 4-byte word reversed.
export function importDci(img: Uint8Array, dci: Uint8Array): string {
  // A .VMI is only a 108-byte description; the save itself is the .VMS named at 0x50
  if (dci.length === 108) {
    const vms = new TextDecoder().decode(dci.subarray(0x50, 0x58)).replace(/[\0 ]+$/, '')
    throw new Error(`That's a .VMI, which only describes a save. The save data is ${vms}.VMS, a separate file.`)
  }
  if (!isDci(dci)) throw new Error(`Not a .dci file (${dci.length} bytes)`)
  const name = nameAt(dci, 0)
  const blocks = u16(dci, 0x18)
  if (dci.length !== DCI_HEADER + blocks * BLOCK)
    throw new Error(`${name}: DCI is ${dci.length} bytes, expected ${DCI_HEADER + blocks * BLOCK}`)
  if (list(img).some((e) => e.name === name))
    throw new Error(`${name} is already on this VMU, delete it in the BIOS first`)
  const slot = slots(img).find((at) => img[at] === 0)
  if (slot === undefined) throw new Error(t('VMU directory is full'))
  const fat = u16(img, ROOT * BLOCK + 0x46) * BLOCK
  const userBlocks = u16(img, ROOT * BLOCK + 0x50)
  // Data files are allocated from the top of user space down, like the BIOS does.
  const free: number[] = []
  for (let b = userBlocks - 1; b >= 0 && free.length < blocks; b--) if (u16(img, fat + b * 2) === 0xfffc) free.push(b)
  if (free.length < blocks)
    throw new Error(t('{name} needs {blocks} blocks, the VMU has {free} free', { name, blocks, free: free.length }))
  free.forEach((b, i) => {
    const next = free[i + 1] ?? END
    img.set([next & 0xff, next >> 8], fat + b * 2)
    img.set(swapWords(dci.subarray(DCI_HEADER + i * BLOCK, DCI_HEADER + (i + 1) * BLOCK)), b * BLOCK)
  })
  img.set(dci.subarray(0, DCI_HEADER), slot)
  img.set([free[0] & 0xff, free[0] >> 8], slot + 2)
  return name
}

export function freeBlocks(img: Uint8Array): number {
  slots(img) // checks it's a VMU image
  const fat = u16(img, ROOT * BLOCK + 0x46) * BLOCK
  let free = 0
  for (let b = 0; b < u16(img, ROOT * BLOCK + 0x50); b++) if (u16(img, fat + b * 2) === 0xfffc) free++
  return free
}

// A new data file, as the BIOS writes one: its directory entry (data file, not copy protected, the time in BCD with
// the weekday from Monday = 0), then importDci. Checked against a card the game saved to: byte for byte the same
export function addFile(img: Uint8Array, name: string, file: Uint8Array, date = new Date()): void {
  const bcd = (n: number) => ((n / 10) << 4) | (n % 10)
  const entry = new Uint8Array(DCI_HEADER)
  entry[0] = 0x33
  entry.set(new TextEncoder().encode(name.padEnd(12, ' ').slice(0, 12)), 4)
  const year = date.getFullYear()
  entry.set(
    [
      Math.floor(year / 100),
      year % 100,
      date.getMonth() + 1,
      date.getDate(),
      date.getHours(),
      date.getMinutes(),
      date.getSeconds(),
      (date.getDay() + 6) % 7,
    ].map(bcd),
    0x10,
  )
  entry[0x18] = file.length / BLOCK
  const dci = new Uint8Array(DCI_HEADER + file.length)
  dci.set(entry)
  dci.set(swapWords(file), DCI_HEADER)
  importDci(img, dci)
}

function chain(img: Uint8Array, name: string): number[] {
  const entry = list(img).find((e) => e.name === name)
  if (!entry) throw new Error(`No file ${name} on this VMU`)
  const fat = u16(img, ROOT * BLOCK + 0x46) * BLOCK
  const blocks: number[] = []
  for (let b = entry.firstBlock; b !== END; b = u16(img, fat + b * 2)) {
    if (b > ROOT || blocks.length >= entry.blocks) throw new Error(t('Broken FAT chain for {name}', { name }))
    blocks.push(b)
  }
  if (blocks.length !== entry.blocks)
    throw new Error(t('FAT chain for {name} is shorter than its directory entry', { name }))
  return blocks
}

export function extract(img: Uint8Array, name: string): Uint8Array {
  const blocks = chain(img, name)
  const out = new Uint8Array(blocks.length * BLOCK)
  blocks.forEach((b, i) => {
    out.set(img.subarray(b * BLOCK, (b + 1) * BLOCK), i * BLOCK)
  })
  return out
}

export function replace(img: Uint8Array, name: string, file: Uint8Array): void {
  const blocks = chain(img, name)
  if (file.length !== blocks.length * BLOCK)
    throw new Error(
      t('{name} is {expected} bytes on the VMU, the new file is {size}', {
        name,
        expected: blocks.length * BLOCK,
        size: file.length,
      }),
    )
  blocks.forEach((b, i) => {
    img.set(file.subarray(i * BLOCK, (i + 1) * BLOCK), b * BLOCK)
  })
}
