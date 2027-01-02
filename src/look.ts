// The page's language and look: loads and applies both as it is imported, before main.tsx's own code runs. A module that
// calls t() as it loads must import this one first, or it gets English
import { signal } from '@preact/signals'
import boringCss from './boring.css?inline'
import { loadLanguage, t, translatePage } from './strings'

// Before anything is built: the page's language and its text (strings.ts)
await loadLanguage()

translatePage()

// The looks, from the game's own to the plainest (style.css html[data-look]), for the Look menu (ui/menus.tsx). The window
// background drifts and the pickers' scroll arrows bob in all but reduce-motion (and not if the system asks for less
// motion); boring swaps the game theme for the pre-theme boring.css, kept in ?css=boring. Remembered; ?css=boring starts
// it boring
export const LOOKS = [
  { id: 'faithful', name: () => t('Faithful'), note: () => t('Buttons are bare words, as the game draws them') },
  { id: 'borders', name: () => t('Buttons with borders'), note: () => t('Filled and outlined in yellow') },
  { id: 'reduce-motion', name: () => t('Reduce motion'), note: () => t('Outlined, and the background holds still') },
  { id: 'boring', name: () => t('Boring CSS'), note: () => t('A plain page in the system font') },
]
export const look = signal('')

const boringStyle = document.createElement('style')
boringStyle.textContent = boringCss

const applyLook = (id: string) => {
  look.value = id
  document.documentElement.dataset.look = id
  const on = id === 'boring'
  const url = new URL(location.href)
  if (on) url.searchParams.set('css', 'boring')
  else url.searchParams.delete('css')
  history.replaceState(null, '', url)
  // The game sheet is a <link> once built, Vite's <style> in dev
  for (const el of document.querySelectorAll<HTMLLinkElement | HTMLStyleElement>(
    'link[rel=stylesheet], style[data-vite-dev-id]',
  ))
    if (el.sheet) el.sheet.disabled = on
  if (on) document.head.append(boringStyle)
  else boringStyle.remove()
}
export const setLook = (id: string) => {
  localStorage.setItem('look', id)
  applyLook(id)
}
const saved = localStorage.getItem('look')
applyLook(
  new URLSearchParams(location.search).get('css') === 'boring'
    ? 'boring'
    : (LOOKS.find(({ id }) => id === saved)?.id ?? 'faithful'),
)
// A boring load is kept hidden until here by index.html's inline script, so the game theme doesn't flash first
document.documentElement.style.visibility = ''
