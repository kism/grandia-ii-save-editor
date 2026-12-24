// CLI over src/vmu.ts: list, extract, replace and import files in a Flycast VMU image.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { extract, importDci, list, replace } from '../src/vmu.ts'
import { stamp } from './saves-dir.ts'

// Writes the image back, first copying what the file held to <bin>.<local time>.bak
const save = (bin: string, img: Uint8Array) => {
  const backup = `${bin}.${stamp()}.bak`
  // Two edits in the same second keep the older copy, so the original is never lost
  if (!existsSync(backup)) copyFileSync(bin, backup)
  writeFileSync(bin, img)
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
      save(bin, img)
    } else if (cmd === 'import' && name) {
      const imported = importDci(img, new Uint8Array(readFileSync(name)))
      save(bin, img)
      console.log(`imported ${imported}`)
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
