// The /patch page's fix for grandia2.exe under Wine (CrossOver, Proton): four bytes, for one build of it. No DOM, so
// Vitest covers it

export const SIZE = 3198464
// SHA-256 of Steam's grandia2.exe (the default branch, build 8485014), and of the same with EDITS
export const ORIGINAL = 'adb2bc70dd4707fdb6a6163a867bfdecceb55fc3391486e2902c16d1ce77d3e3'
export const PATCHED = 'cbedb9ec8ac03289172a9dd3d28248f9c20bfd6c5fdf1b550be3901bc7ce1800'

// File offsets
export const EDITS = [
  // PE header characteristics: + LARGE_ADDRESS_AWARE (0x20), so 4 GB of addresses rather than 2
  { at: 0x14e, from: [0x02], to: [0x22] },
  // Movies: jns -> jmp. Carry on when the Video Resizer can't be made (Proton refuses), rather than exit
  { at: 0x24c54c, from: [0x79], to: [0xeb] },
  // Movies: je -> nop, jmp. Always the game's own way without the Video Resizer (CResizerDMO), which Wine can't connect
  { at: 0x24c7f5, from: [0x0f, 0x84], to: [0x90, 0xe9] },
]

export async function sha256(bytes: Uint8Array<ArrayBuffer>) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function applyEdits(bytes: Uint8Array<ArrayBuffer>) {
  const out = bytes.slice()
  for (const { at, from, to } of EDITS) {
    if (from.some((b, i) => bytes[at + i] !== b)) throw new Error(`Unexpected bytes at 0x${at.toString(16)}`)
    out.set(to, at)
  }
  return out
}

// The patched copy of the one file this fits, checked against the exe that was tried in the game
export async function patch(bytes: Uint8Array<ArrayBuffer>) {
  if ((await sha256(bytes)) !== ORIGINAL) throw new Error('Not the grandia2.exe this patch is for')
  const out = applyEdits(bytes)
  if ((await sha256(out)) !== PATCHED) throw new Error('The patched file came out wrong')
  return out
}
