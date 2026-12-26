// Opening, replacing and downloading: files between the page and editor.ts, and the status line that says how it went

import type bundledSaves from 'virtual:bundled-saves'
import { signal } from '@preact/signals'
import * as editor from './editor'
import { openFile } from './file'
import { progress } from './pickups'
import { crcMatches, isPc, load, replaceData } from './save'
import { t } from './strings'
import { addFile } from './vmu'

export const status = signal('')
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e))

// The VMU window (ui/card.tsx): opened from the toolbar, and by a VMU image waiting for a save to be picked
export const cardOpen = signal(false)

// A phone: the width the style sheets' narrow layouts start at
const media = matchMedia('(max-width: 600px)')
export const narrow = signal(media.matches)
media.addEventListener('change', () => {
  narrow.value = media.matches
})

// Opens a file as if dropped, asking first if edits would be lost. Returns whether it loaded
export async function open(file: File, options: editor.OpenOptions = {}) {
  const { local, replaced } = options
  if (
    (replaced ? editor.changed.value.length > 0 || editor.nameChanged.value : editor.unsaved.value) &&
    !confirm(
      t("Discard your changes to {file}? They haven't been downloaded.", { file: editor.original.value?.name ?? '' }),
    )
  )
    return false
  try {
    if (!editor.openBytes(new Uint8Array(await file.arrayBuffer()), file.name, options)) {
      status.value = t('Pick a save on {file}', { file: file.name })
      cardOpen.value = true
      return true
    }
    // For /maps to show what it has collected (viewer.ts), kept in this browser
    localStorage.setItem('last-save', JSON.stringify(progress(editor.save.value as DataView)))
    let text = t('Loaded {file}', { file: editor.original.value?.source ?? file.name })
    // The download takes the same name, so it's easy to save over the only copy
    if (!local) text += t('. Keep a copy of the original: the download has the same name')
    if (!crcMatches(editor.save.value as DataView))
      text += t(". Warning: its checksum doesn't match, so the file may be damaged. Downloading fixes it")
    status.value = text
    // On a phone the editor is off the bottom of the screen: go to it, once it's drawn, from the line that says what was
    // loaded
    if (narrow.value && !replaced) setTimeout(() => document.getElementById('status')?.scrollIntoView())
    return true
  } catch (e) {
    status.value = reason(e)
    return false
  }
}

// Whether the save that's open is a Dreamcast one, which has the VMU window
export const isDreamcast = () => !!editor.save.value && !isPc(editor.save.value)

export const bundledFile = async ({ url, name }: (typeof bundledSaves)[number]) =>
  new File([await (await fetch(url)).arrayBuffer()], name)

// Puts another save in place of one on the open VMU image (or the one .VMS or .dci). The replacement keeps the target's
// header and icon (replaceData), and Download stays lit until it's downloaded. Into an empty slot (card.empty) it goes as
// a new file, under its own header if it's a Dreamcast save, else under the first Grandia II save's on the card (for the
// icon)
export async function replaceSave(target: string, source: File) {
  const opened = editor.original.value
  if (!opened) return
  const { card, local, name } = opened
  const fresh = !!card?.empty.includes(target)
  try {
    const from = openFile(new Uint8Array(await source.arrayBuffer())).vms
    let file: Uint8Array<ArrayBuffer>
    if (card && fresh) {
      file = card.raw.slice()
      addFile(file, target, replaceData(isPc(load(from)) ? openFile(card.raw, card.saves[0]).vms : from, from))
    } else {
      const into = card ? openFile(card.raw, target) : opened
      file = into.pack(replaceData(into.vms, from))
    }
    if (await open(new File([file], name), { local, pick: card && target, replaced: true }))
      status.value = fresh
        ? t('Put {file} in {save}. Download to keep it', { save: target, file: source.name })
        : t('Replaced {save} with {file}. Download to keep it', { save: target, file: source.name })
  } catch (e) {
    // Close the VMU window so the reason shows
    cardOpen.value = false
    status.value = fresh
      ? t('Could not put {file} in {save}: {reason}', { save: target, file: source.name, reason: reason(e) })
      : t('Could not replace {save}: {reason}', { save: target, reason: reason(e) })
  }
}

export const download = (bytes: Uint8Array<ArrayBuffer>, name: string) => {
  const url = URL.createObjectURL(new Blob([bytes]))
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  // Once the click has been handled, so the browser has the file
  setTimeout(() => URL.revokeObjectURL(url))
}

// The edited save: downloaded, or written over the file it came from in the SAVES folder (scripts/saves-dir.ts), which
// only the dev server has
export async function saveEdited() {
  const { name, local } = editor.original.value ?? {}
  if (!name) return
  try {
    const bytes = editor.pack()
    if (!import.meta.env.DEV || !local) {
      download(bytes, name)
      editor.downloaded()
      return
    }
    const res = await fetch(`/__saves/${encodeURIComponent(name)}`, { method: 'PUT', body: new Blob([bytes]) })
    if (!res.ok) throw new Error(await res.text())
    const { path, backup } = await res.json()
    editor.savedOver()
    status.value = t('Saved over {path} (the original is in {backup})', { path, backup })
  } catch (e) {
    status.value = t('Could not save: {reason}', { reason: reason(e) })
  }
}
