// Read and patch files inside a raw 128 KB Dreamcast VMU image (Flycast's vmu_save_A1.bin).
// ponytail: replace rewrites a file in place at the same size; importDci adds a data file but not a mini-game (0xCC).
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { DCI_HEADER, isDci, swapWords } from '../src/save.ts'

const BLOCK = 512
const ROOT = 255
const END = 0xfffa

type Entry = { name: string; firstBlock: number; blocks: number }

const u16 = (img: Uint8Array, at: number) => img[at] | (img[at + 1] << 8)

const nameAt = (bytes: Uint8Array, at: number) =>
  new TextDecoder().decode(bytes.subarray(at + 4, at + 16)).replace(/[\0 ]+$/, '')

// Offsets of every 32-byte directory slot, used or not.
function slots(img: Uint8Array): number[] {
  if (img.length !== 256 * BLOCK) throw new Error(`Not a VMU image (${img.length} bytes, expected ${256 * BLOCK})`)
  const dirBlock = u16(img, ROOT * BLOCK + 0x4a)
  const dirSize = u16(img, ROOT * BLOCK + 0x4c)
  const out: number[] = []
  for (let b = 0; b < dirSize; b++) {
    for (let at = (dirBlock - b) * BLOCK; at < (dirBlock - b + 1) * BLOCK; at += 32) out.push(at)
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
  if (dci[0] !== 0x33) throw new Error(`${name} is not a data file`)
  if (dci.length !== 32 + blocks * BLOCK)
    throw new Error(`${name}: DCI is ${dci.length} bytes, expected ${32 + blocks * BLOCK}`)
  if (list(img).some((e) => e.name === name))
    throw new Error(`${name} is already on this VMU, delete it in the BIOS first`)
  const slot = slots(img).find((at) => img[at] === 0)
  if (slot === undefined) throw new Error('VMU directory is full')
  const fat = u16(img, ROOT * BLOCK + 0x46) * BLOCK
  const userBlocks = u16(img, ROOT * BLOCK + 0x50)
  // Data files are allocated from the top of user space down, like the BIOS does.
  const free: number[] = []
  for (let b = userBlocks - 1; b >= 0 && free.length < blocks; b--) if (u16(img, fat + b * 2) === 0xfffc) free.push(b)
  if (free.length < blocks) throw new Error(`${name} needs ${blocks} blocks, the VMU has ${free.length} free`)
  free.forEach((b, i) => {
    const next = free[i + 1] ?? END
    img.set([next & 0xff, next >> 8], fat + b * 2)
    img.set(swapWords(dci.subarray(DCI_HEADER + i * BLOCK, DCI_HEADER + (i + 1) * BLOCK)), b * BLOCK)
  })
  img.set(dci.subarray(0, 32), slot)
  img.set([free[0] & 0xff, free[0] >> 8], slot + 2)
  return name
}

function chain(img: Uint8Array, name: string): number[] {
  const entry = list(img).find((e) => e.name === name)
  if (!entry) throw new Error(`No file ${name} on this VMU`)
  const fat = u16(img, ROOT * BLOCK + 0x46) * BLOCK
  const blocks: number[] = []
  for (let b = entry.firstBlock; b !== END; b = u16(img, fat + b * 2)) {
    if (b > ROOT || blocks.length >= entry.blocks) throw new Error(`Broken FAT chain for ${name}`)
    blocks.push(b)
  }
  if (blocks.length !== entry.blocks) throw new Error(`FAT chain for ${name} is shorter than its directory entry`)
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
    throw new Error(`${name} is ${blocks.length * BLOCK} bytes on the VMU, the new file is ${file.length}`)
  blocks.forEach((b, i) => {
    img.set(file.subarray(i * BLOCK, (i + 1) * BLOCK), b * BLOCK)
  })
}

if (import.meta.main) {
  try {
    const [cmd, bin, name, path] = process.argv.slice(2)
    const img = bin ? new Uint8Array(readFileSync(bin)) : new Uint8Array()
    if (cmd === 'list' && bin) {
      for (const e of list(img)) console.log(`${e.name.padEnd(12)} ${e.blocks} blocks`)
    } else if (cmd === 'extract' && path) {
      writeFileSync(path, extract(img, name))
    } else if (cmd === 'replace' && path) {
      replace(img, name, new Uint8Array(readFileSync(path)))
      copyFileSync(bin, `${bin}.bak`)
      writeFileSync(bin, img)
    } else if (cmd === 'import' && name) {
      console.log(`imported ${importDci(img, new Uint8Array(readFileSync(name)))}`)
      copyFileSync(bin, `${bin}.bak`)
      writeFileSync(bin, img)
    } else {
      console.error(
        'usage: node scripts/vmu.ts list <vmu.bin> | extract <vmu.bin> <NAME> <out> | replace <vmu.bin> <NAME> <in> | import <vmu.bin> <file.dci>',
      )
      process.exit(1)
    }
  } catch (e) {
    console.error(`error: ${e instanceof Error ? e.message : e}`)
    process.exit(1)
  }
}
