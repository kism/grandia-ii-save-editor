// The editor's start: the page is index.html's, with src/ui/ in it, over the save in editor.ts

import bundledSaves from 'virtual:bundled-saves'
import { effect } from '@preact/signals'
import { render } from 'preact'
import './look'
import './tooltip'
import { dangerous, gameRules, hideSpoilers, save, showEverything, unsaved } from './editor'
import { bundledFile, open } from './files'
import { icon, isPc } from './save'
import { App } from './ui/app'
import { menu, warned } from './ui/menus'
import { savesOpen } from './ui/saves'
import { Windows } from './ui/windows'

// A text box is :focus-visible however it was focused, so html[data-keys] tells Tab from a click: a clicked box shows
// no focus box, only the bar on the row pointed at; one reached from the keyboard keeps it (style.css)
addEventListener('pointerdown', () => delete document.documentElement.dataset.keys)
addEventListener('keydown', (e) => {
  if (e.key === 'Tab') document.documentElement.dataset.keys = ''
})
// Clicking into a box selects all of it, so typing replaces the value. The click's mouseup would collapse the
// selection focus made, so it selects again then; a click in a box that already has focus places the caret as usual
let justFocused: EventTarget | null = null
const selectable = (t: EventTarget | null): t is HTMLInputElement =>
  t instanceof HTMLInputElement && ['number', 'text', 'search'].includes(t.type)
addEventListener('focusin', (e) => {
  if (!selectable(e.target)) return
  e.target.select()
  justFocused = e.target
})
addEventListener('click', (e) => {
  if (e.target === justFocused && selectable(e.target)) e.target.select()
  justFocused = null
})

// The four options and whether their warning has been read, a 0 or 1 each, in a cookie for its expiry: a week after the last visit, as each one writes it again
const OPTIONS = [showEverything, hideSpoilers, dangerous, gameRules, warned]
const kept = document.cookie.match(/(?:^|; )options=([01]{5})(?:;|$)/)?.[1]
if (kept) {
  OPTIONS.forEach((option, i) => {
    option.value = kept[i] === '1'
  })
  // Only dangerous edits let the rules go
  if (!dangerous.value) gameRules.value = true
}
effect(() => {
  const now = OPTIONS.map((option) => (option.value ? 1 : 0)).join('')
  // biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API isn't in every browser, and only answers later
  document.cookie = `options=${now}; max-age=${7 * 24 * 60 * 60}; path=/; samesite=lax`
})

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
render(<App />, byId('app'))
render(<Windows />, byId('windows'))

// The bar. Saves is a link to /saves (index.html), so a click that asks for a new tab or window still gets one
byId('saves').ariaHasPopup = 'dialog'
byId('saves').addEventListener('click', (e) => {
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
  e.preventDefault()
  savesOpen.value = {}
})
for (const id of ['info', 'language', 'look'] as const)
  byId(id).addEventListener('click', () => {
    menu.value = id
  })

// The tab shows the loaded save's own icon (save.ts icon()), and the site's (Ryudo) otherwise
const favicon = document.querySelector('link[rel=icon]') as HTMLLinkElement
const siteIcon = favicon.href
effect(() => {
  const view = save.value
  // Where saves live, until one is open
  byId('help').hidden = !!view
  if (!view || isPc(view)) {
    favicon.href = siteIcon
    return
  }
  const canvas = Object.assign(document.createElement('canvas'), { width: 32, height: 32 })
  canvas.getContext('2d')?.putImageData(new ImageData(icon(view), 32), 0, 0)
  favicon.href = canvas.toDataURL()
})

addEventListener('beforeunload', (e) => {
  if (unsaved.value) e.preventDefault()
})

const fileInput = byId<HTMLInputElement>('file')
const drop = byId<HTMLLabelElement>('drop')
fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0]
  // Cleared if it isn't opened, so picking the same file again counts as a change
  if (file)
    open(file).then((opened) => {
      if (!opened) fileInput.value = ''
    })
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

// "Open in editor" on the /saves page (scripts/saves-page.tsx): ?save=<file name> opens that bundled save
const asked = bundledSaves.find((s) => s.name === new URLSearchParams(location.search).get('save'))
// A file chosen while the page was still loading, before anything listened for it, comes first
const early = fileInput.files?.[0]
if (early) open(early)
else if (asked) open(await bundledFile(asked))
