import { start as startBitmapText, stop as stopBitmapText } from './bitmapText'
import boringCss from './boring.css?inline'
import { type Opened, openFile } from './file'
import {
  crcMatches,
  FIELDS,
  formatFrames,
  icon,
  isPc,
  limit,
  load,
  read,
  readName,
  updateCrc,
  write,
  writeName,
} from './save'

// The top-right button swaps the game theme (style.css, with bitmapText.ts drawing its font) for the pre-theme
// boring.css, kept in ?css=boring.
// ponytail: a ?css=boring load paints the game theme for a moment first; two public/ sheets toggled by disabled
// would avoid that
const cssToggle = document.getElementById('css-toggle') as HTMLButtonElement
const boringStyle = Object.assign(document.createElement('style'), { textContent: boringCss })
function applyCss(boring: boolean) {
  cssToggle.setAttribute('aria-pressed', String(boring))
  cssToggle.textContent = boring ? 'Switch back to fun CSS' : 'Switch to boring CSS'
  const url = new URL(location.href)
  if (boring) url.searchParams.set('css', 'boring')
  else url.searchParams.delete('css')
  history.replaceState(null, '', url)
  // The game sheet is a <link> once built, Vite's <style> in dev
  for (const el of document.querySelectorAll<HTMLLinkElement | HTMLStyleElement>(
    'link[rel=stylesheet], style[data-vite-dev-id]',
  ))
    if (el.sheet) el.sheet.disabled = boring
  if (boring) {
    document.head.append(boringStyle)
    stopBitmapText()
  } else {
    boringStyle.remove()
    startBitmapText()
  }
}
applyCss(new URLSearchParams(location.search).get('css') === 'boring')
cssToggle.addEventListener('click', () => applyCss(cssToggle.getAttribute('aria-pressed') !== 'true'))

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const form = byId<HTMLFormElement>('editor')
const fileInput = byId<HTMLInputElement>('file')
const drop = byId<HTMLLabelElement>('drop')
const status = byId<HTMLParagraphElement>('status')
const nameInput = byId<HTMLInputElement>('name')
const downloadButton = form.querySelector('button') as HTMLButtonElement

// Per-field UI that follows the input's value. Setting .value from code fires no event, so open() and the game limits
// checkbox run these after they do
const refresh: (() => void)[] = []
const gameLimits = byId<HTMLInputElement>('game-limits')

// One fieldset per group, one number input per field
const inputs = FIELDS.map((f, i) => {
  let group = form.querySelector<HTMLFieldSetElement>(`fieldset[data-group="${f.group}"]`)
  if (!group) {
    group = document.createElement('fieldset')
    group.dataset.group = f.group
    group.append(Object.assign(document.createElement('legend'), { textContent: f.group }))
    form.append(group)
  }
  const input = Object.assign(document.createElement('input'), {
    id: `field-${i}`,
    type: 'number',
    min: '0',
    max: String(limit(f, true)),
    required: true,
  })
  const label = document.createElement('label')
  // style.css shows the character's portrait from the game on this row
  if (f.name.endsWith(' current')) label.dataset.face = f.name.split(' ')[0].toLowerCase()
  const text = document.createTextNode(f.name)
  label.append(text, input)
  group.append(label)
  if (f.frames) {
    const show = () => {
      text.data = input.validity.valid ? `${f.name} (${formatFrames(input.valueAsNumber)})` : f.name
    }
    input.addEventListener('input', show)
    refresh.push(show)
  }
  // Books and eggs: a have-it-or-not checkbox while game limits are on. The number input stays the value that is read
  // and written; it comes back for a save that already holds more than one, so that shows as invalid, not clamped
  if (f.gameMax === 1) {
    const box = Object.assign(document.createElement('input'), { id: `field-${i}-box`, type: 'checkbox' })
    label.append(box)
    const sync = () => {
      const useBox = gameLimits.checked && Number(input.value) <= 1
      box.hidden = !useBox
      input.hidden = useBox
      box.checked = input.value === '1'
      // The label names (and clicking it toggles) whichever is showing
      label.htmlFor = useBox ? box.id : input.id
    }
    box.addEventListener('change', () => {
      input.value = box.checked ? '1' : '0'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    input.addEventListener('input', sync)
    refresh.push(sync)
  }
  return input
})

// "Game limits" checkbox: on, fields with a gameMax (books, eggs) cap at what regular play allows. The native max
// flags values over it and blocks the download; write() checks again
gameLimits.addEventListener('change', () => {
  FIELDS.forEach((f, i) => {
    inputs[i].max = String(limit(f, gameLimits.checked))
  })
  for (const r of refresh) r()
})
for (const r of refresh) r()

// The tab shows the loaded save's own icon (save.ts icon()), and the site's (Ryudo) otherwise
const favicon = document.querySelector('link[rel=icon]') as HTMLLinkElement
const siteIcon = favicon.href
function showIcon(view?: DataView) {
  if (!view || isPc(view)) {
    favicon.href = siteIcon
    return
  }
  const canvas = Object.assign(document.createElement('canvas'), { width: 32, height: 32 })
  canvas.getContext('2d')?.putImageData(new ImageData(icon(view), 32), 0, 0)
  favicon.href = canvas.toDataURL()
}

// The opened file's VMS, and how to pack the edit back into the same kind of file (file.ts)
let original: (Opened & { name: string }) | undefined

async function open(file: File) {
  try {
    const opened = openFile(new Uint8Array(await file.arrayBuffer()))
    const view = load(opened.vms)
    // defaultValue is what the file had, so the form can tell when something differs from it
    FIELDS.forEach((f, i) => {
      inputs[i].defaultValue = inputs[i].value = String(read(view, f))
    })
    nameInput.defaultValue = nameInput.value = readName(view)
    for (const r of refresh) r()
    downloadButton.classList.remove('changed')
    original = { ...opened, name: file.name }
    showIcon(view)
    form.hidden = false
    status.textContent = `Loaded ${opened.source ?? file.name}`
    if (!crcMatches(view))
      status.textContent += `. Warning: its checksum doesn't match, so the file may be damaged. Downloading fixes it`
  } catch (e) {
    showIcon()
    form.hidden = true
    status.textContent = e instanceof Error ? e.message : String(e)
  }
}

form.addEventListener('input', () => {
  const changed = [nameInput, ...inputs].some((input) => input.value !== input.defaultValue)
  downloadButton.classList.toggle('changed', changed)
})

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0]
  if (file) open(file)
})
drop.addEventListener('dragover', (e) => {
  e.preventDefault()
  drop.classList.add('dragging')
})
// dragleave also fires when moving over the label's own children, so only clear it on really leaving
drop.addEventListener('dragleave', (e) => {
  if (!drop.contains(e.relatedTarget as Node | null)) drop.classList.remove('dragging')
})
drop.addEventListener('drop', (e) => {
  e.preventDefault()
  drop.classList.remove('dragging')
  const file = e.dataTransfer?.files[0]
  if (file) open(file)
})

// Writes into a copy of the original bytes, so undocumented ones stay as they were
form.addEventListener('submit', (e) => {
  e.preventDefault()
  if (!original) return
  try {
    const bytes = original.vms.slice()
    const view = load(bytes)
    FIELDS.forEach((f, i) => {
      write(view, f, inputs[i].valueAsNumber, gameLimits.checked)
    })
    writeName(view, nameInput.value)
    updateCrc(view)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([original.pack(bytes)]))
    a.download = original.name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href))
  } catch (err) {
    status.textContent = `Could not save: ${err instanceof Error ? err.message : err}`
  }
})
