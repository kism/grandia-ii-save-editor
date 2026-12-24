// The page's language and look: loads and applies both as it is imported, before main.ts's own code runs. A module that
// calls t() as it loads must import this one first, or it gets English
import { start as startBitmapText, stop as stopBitmapText } from './bitmapText'
import boringCss from './boring.css?inline'
import { byId, make } from './dom'
import { LANGUAGES, loadLanguage, t } from './strings'

// Before anything is built: the page's language and its text (strings.ts)
export const language = await loadLanguage()

// index.html's text in the page's language (strings.ts): each [data-t] element's content, inline markup and all, keyed
// by its English with the spacing collapsed, and every title, placeholder and aria-label. Touches only what has a
// translation. Before anything below reads them (the options copy their titles)
const translatePage = () => {
  document.title = t(document.title)
  for (const el of document.querySelectorAll('[data-t]')) {
    const en = el.innerHTML.trim().replace(/\s+/g, ' ')
    if (t(en) !== en) el.innerHTML = t(en)
  }
  for (const el of document.querySelectorAll('[title], [placeholder], [aria-label]'))
    for (const name of ['title', 'placeholder', 'aria-label']) {
      const en = el.getAttribute(name)
      if (en && t(en) !== en) el.setAttribute(name, t(en))
    }
}
translatePage()

// Top right, the Look menu: a picker window of looks, from the game's own to the plainest (style.css html[data-look]).
// Picking one applies it at once, so the page shows it behind the window. The window background drifts and the
// pickers' scroll arrows bob in all but reduce-motion (and not if the system asks for less motion); boring swaps the
// game theme and bitmapText.ts's font for the pre-theme boring.css, kept in ?css=boring. Remembered; ?css=boring
// starts it boring.
const LOOKS = [
  { id: 'faithful', name: t('Faithful'), note: t('Buttons are bare words, as the game draws them') },
  { id: 'borders', name: t('Buttons with borders'), note: t('Filled and outlined in yellow') },
  { id: 'reduce-motion', name: t('Reduce motion'), note: t('Outlined, and the background holds still') },
  { id: 'boring', name: t('Boring CSS'), note: t('A plain page in the system font') },
]

// Beside it, the Language menu, the same kind of picker. Picking one reloads the page in it (the page is built once, in
// one language), remembered and in the URL so a link keeps it. Leaving with edits not downloaded asks first
// (beforeunload, main.ts)
const languageList = byId('language-list')
for (const [code, name] of Object.entries(LANGUAGES)) {
  const radio = make('input', {
    type: 'radio',
    name: 'language',
    value: code,
    checked: code === language,
  })
  radio.addEventListener('change', () => {
    localStorage.setItem('lang', code)
    const url = new URL(location.href)
    url.searchParams.set('lang', code)
    location.assign(url)
  })
  languageList.append(make('label', { className: 'option', lang: code }, radio, make('span', {}, name)))
}
const languageDialog = byId<HTMLDialogElement>('language-dialog')
byId('language').addEventListener('click', () => languageDialog.showModal())

const lookDialog = byId<HTMLDialogElement>('look-dialog')
const lookRadios = LOOKS.map(({ id, name, note }, i) => {
  const radio = make('input', { type: 'radio', name: 'look', value: id })
  radio.addEventListener('change', () => {
    localStorage.setItem('look', id)
    applyLook(i)
  })
  const text = make('span', {}, name, make('small', {}, note))
  byId('look-list').append(make('label', { className: 'option' }, radio, text))
  return radio
})
byId('look').addEventListener('click', () => lookDialog.showModal())

const boringStyle = make('style', { textContent: boringCss })
let boring: boolean | undefined
function applyCss(on: boolean) {
  if (on === boring) return
  boring = on
  const url = new URL(location.href)
  if (on) url.searchParams.set('css', 'boring')
  else url.searchParams.delete('css')
  history.replaceState(null, '', url)
  // The game sheet is a <link> once built, Vite's <style> in dev
  for (const el of document.querySelectorAll<HTMLLinkElement | HTMLStyleElement>(
    'link[rel=stylesheet], style[data-vite-dev-id]',
  ))
    if (el.sheet) el.sheet.disabled = on
  if (on) {
    document.head.append(boringStyle)
  } else boringStyle.remove()
  pixelText.disabled = on
  applyPixelText()
}

// "Pixel-perfect text": bitmapText.ts's canvas, with the game theme only. Remembered; off by default
const pixelText = byId<HTMLInputElement>('pixel-text')
pixelText.checked = localStorage.getItem('pixel-text') === '1'
function applyPixelText() {
  if (pixelText.checked && !boring) startBitmapText()
  else stopBitmapText()
}
pixelText.addEventListener('change', () => {
  localStorage.setItem('pixel-text', pixelText.checked ? '1' : '0')
  applyPixelText()
})

function applyLook(i: number) {
  lookRadios[i].checked = true
  document.documentElement.dataset.look = LOOKS[i].id
  applyCss(LOOKS[i].id === 'boring')
}
const lookIndex = (id: string | null) => LOOKS.findIndex((look) => look.id === id)
const savedLook = lookIndex(localStorage.getItem('look'))
applyLook(
  new URLSearchParams(location.search).get('css') === 'boring'
    ? lookIndex('boring')
    : savedLook >= 0
      ? savedLook
      : lookIndex('faithful'),
)
// A boring load is kept hidden until here by index.html's inline script, so the game theme doesn't flash first
document.documentElement.style.visibility = ''
