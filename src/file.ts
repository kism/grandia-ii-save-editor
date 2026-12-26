// Whatever was dropped, as the plain Grandia II VMS inside it plus how to pack an edited copy back into the same kind of
// file: a .VMS as is, a .dci (directory entry + word-swapped VMS), or a whole VMU image (Flycast's vmu_save_A1.bin).
// load() in save.ts then checks the VMS itself.
import { DCI_HEADER, isDci, load, swapWords } from './save.ts'
import { t } from './strings.ts'
import { BLOCK, extract, freeBlocks, list, replace, VMU_SIZE } from './vmu.ts'

export type Opened = {
  vms: Uint8Array<ArrayBuffer>
  // What to say in the status line, e.g. "GRANDIA2_000 from the VMU image"
  source?: string
  pack: (vms: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer>
  // A VMU image: the card as opened, the names of the Grandia II saves on it and of the slots a new one could take
  // (ui/card.tsx, the VMU window), and which save this is
  card?: { raw: Uint8Array<ArrayBuffer>; saves: string[]; empty: string[]; name: string }
}

// The game's save slots 1-10 are files GRANDIA2_000 to GRANDIA2_009 ("%s%03d" in /BIN/GR2TITLE.BIN and FIELD.BIN, which
// try 0-9 in turn); any of them can be missing. Each save takes 9 blocks
export const SLOTS = Array.from({ length: 10 }, (_, i) => `GRANDIA2_${String(i).padStart(3, '0')}`)
const SAVE_BLOCKS = 9

const isGrandia = (name: string) => name.startsWith('GRANDIA2')
const dciName = (bytes: Uint8Array) => String.fromCharCode(...bytes.subarray(4, 16)).replace(/[\0 ]+$/, '')

// pick: which Grandia II save on a VMU image (else the first)
export function openFile(raw: Uint8Array<ArrayBuffer>, pick?: string): Opened {
  // A .VMI is only the 108-byte description that VMU Explorer keeps beside the .VMS
  if (raw.length === 108)
    throw new Error(t("That's the .VMI file, which only describes a save. Drop the .VMS file next to it instead"))

  if (raw.length === VMU_SIZE) {
    const saves = list(raw).filter((e) => isGrandia(e.name))
    if (!saves.length) {
      const others = list(raw).map((e) => e.name)
      throw new Error(
        others.length
          ? t('This VMU image has no Grandia II save on it (it has {files})', { files: others.join(', ') })
          : t('This VMU image has no Grandia II save on it'),
      )
    }
    const name = pick ?? saves[0].name
    if (!saves.some((e) => e.name === name)) throw new Error(t('No save called {name} on this VMU', { name }))
    return {
      card: {
        raw,
        saves: saves.map((e) => e.name),
        empty: freeBlocks(raw) < SAVE_BLOCKS ? [] : SLOTS.filter((slot) => !saves.some((e) => e.name === slot)),
        name,
      },
      vms: new Uint8Array(extract(raw, name)),
      source: t('{name} from the VMU image', { name }),
      pack: (vms) => {
        const img = raw.slice()
        replace(img, name, vms)
        return img
      },
    }
  }

  if (isDci(raw)) {
    const name = dciName(raw)
    if (!isGrandia(name))
      throw new Error(t('This .dci holds {file}, not a Grandia II save', { file: name || t('an unnamed file') }))
    const blocks = raw[0x18] | (raw[0x19] << 8)
    if (raw.length !== DCI_HEADER + blocks * BLOCK)
      throw new Error(
        t('This .dci is cut short ({size} of {expected} bytes)', {
          size: raw.length,
          expected: DCI_HEADER + blocks * BLOCK,
        }),
      )
    const header = raw.slice(0, DCI_HEADER)
    return {
      vms: swapWords(raw.subarray(DCI_HEADER)),
      pack: (vms) => {
        const out = new Uint8Array(DCI_HEADER + vms.length)
        out.set(header)
        out.set(swapWords(vms), DCI_HEADER)
        return out
      },
    }
  }

  return { vms: raw.slice(), pack: (vms) => vms }
}

// A dropped or saved file's bytes straight to its save's data, for reading (a Buffer will do)
export const openSave = (bytes: Uint8Array) => load(openFile(new Uint8Array(bytes)).vms)
