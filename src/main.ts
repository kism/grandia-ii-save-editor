import { start as startBitmapText, stop as stopBitmapText } from './bitmapText'
import boringCss from './boring.css?inline'
import { DCI_HEADER, FIELDS, isDci, load, read, readName, swapWords, write, writeName } from './save'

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

// One fieldset per group, one number input per field
const inputs = FIELDS.map((f) => {
  let group = form.querySelector<HTMLFieldSetElement>(`fieldset[data-group="${f.group}"]`)
  if (!group) {
    group = document.createElement('fieldset')
    group.dataset.group = f.group
    group.append(Object.assign(document.createElement('legend'), { textContent: f.group }))
    form.append(group)
  }
  const input = Object.assign(document.createElement('input'), {
    type: 'number',
    min: '0',
    max: String(f.max),
    required: true,
  })
  const label = document.createElement('label')
  // style.css shows the character's portrait from the game on this row
  if (f.name.endsWith(' current')) label.dataset.face = f.name.split(' ')[0].toLowerCase()
  label.append(f.name, input)
  group.append(label)
  return input
})

// bytes is always the plain VMS; dciHeader is kept to wrap the download back up when a .dci was opened
let original: { bytes: Uint8Array<ArrayBuffer>; dciHeader?: Uint8Array<ArrayBuffer>; name: string } | undefined

async function open(file: File) {
  try {
    const raw = new Uint8Array(await file.arrayBuffer())
    const dciHeader = isDci(raw) ? raw.slice(0, DCI_HEADER) : undefined
    const bytes = dciHeader ? swapWords(raw.subarray(DCI_HEADER)) : raw
    const view = load(bytes)
    // defaultValue is what the file had, so the form can tell when something differs from it
    FIELDS.forEach((f, i) => {
      inputs[i].defaultValue = inputs[i].value = String(read(view, f))
    })
    nameInput.defaultValue = nameInput.value = readName(view)
    downloadButton.classList.remove('changed')
    original = { bytes, dciHeader, name: file.name }
    form.hidden = false
    status.textContent = `Loaded ${file.name}`
  } catch (e) {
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

form.addEventListener('submit', (e) => {
  e.preventDefault()
  if (!original) return
  const bytes = original.bytes.slice()
  const view = load(bytes)
  FIELDS.forEach((f, i) => {
    write(view, f, inputs[i].valueAsNumber)
  })
  writeName(view, nameInput.value)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(original.dciHeader ? [original.dciHeader, swapWords(bytes)] : [bytes]))
  a.download = original.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href))
})
