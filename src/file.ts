// Whatever was dropped, as the plain Grandia II VMS inside it plus how to pack an edited copy back into the same kind of
// file: a .VMS as is, a .dci (directory entry + word-swapped VMS), or a whole VMU image (Flycast's vmu_save_A1.bin).
// load() in save.ts then checks the VMS itself.
import { DCI_HEADER, isDci, swapWords } from './save.ts'
import { t } from './strings.ts'
import { BLOCK, extract, list, replace, VMU_SIZE } from './vmu.ts'

export type Opened = {
  vms: Uint8Array<ArrayBuffer>
  // What to say in the status line, e.g. "GRANDIA2_000 from the VMU image"
  source?: string
  pack: (vms: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer>
}

const isGrandia = (name: string) => name.startsWith('GRANDIA2')
const dciName = (bytes: Uint8Array) => String.fromCharCode(...bytes.subarray(4, 16)).replace(/[\0 ]+$/, '')

export function openFile(raw: Uint8Array<ArrayBuffer>): Opened {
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
    // ponytail: the first Grandia save on the card; a picker if people keep several on one card
    const { name } = saves[0]
    const more = saves.length > 1 ? `, the first of ${saves.length} Grandia II saves on it` : ''
    return {
      vms: new Uint8Array(extract(raw, name)),
      source: `${name} from the VMU image${more}`,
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
