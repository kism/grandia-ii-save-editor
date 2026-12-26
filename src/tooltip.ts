// Tooltips as game windows: any element's title shows in #tooltip (index.html) instead of the browser's own box, on
// mouse hover and on keyboard focus. #tooltip is a popover, so like the modal dialogs it sits above the bitmap text
// canvas and over an open picker. While it shows, the title moves off the element (or the browser would show its
// own too) and aria-describedby points at the window instead; it goes back when the tooltip hides, so screen readers
// and touch keep the plain title the rest of the time.
// ponytail: no tooltips on touch screens (no hover); a tap-to-show would need its own dismiss rules
const tip = document.getElementById('tooltip') as HTMLDivElement
const DELAY = 400 // ms of hovering before it shows, so sweeping the mouse across a window doesn't flash every row
let owner: HTMLElement | undefined
let pending: ReturnType<typeof setTimeout> | undefined

const titled = (target: EventTarget | null) =>
  target instanceof Element ? target.closest<HTMLElement>('[title]:not([title=""])') : null

function hide() {
  clearTimeout(pending)
  if (!owner) return
  owner.title = tip.textContent ?? ''
  owner.removeAttribute('aria-describedby')
  owner = undefined
  if (tip.matches(':popover-open')) tip.hidePopover()
}

// Under the element, or over it when there's no room below; a window's margin inside the viewport, on whole pixels
// for the pixel font
const EDGE = 6
function place(el: HTMLElement) {
  const r = el.getBoundingClientRect()
  const { width, height } = tip.getBoundingClientRect()
  const below = r.bottom + 4
  const top = below + height <= innerHeight - EDGE ? below : r.top - 4 - height
  tip.style.left = `${Math.round(Math.max(EDGE, Math.min(r.left, innerWidth - EDGE - width)))}px`
  tip.style.top = `${Math.round(Math.max(EDGE, top))}px`
}

function show(el: HTMLElement, delay: number) {
  hide()
  owner = el
  tip.textContent = el.title
  el.removeAttribute('title')
  el.setAttribute('aria-describedby', 'tooltip')
  pending = setTimeout(() => {
    if (owner !== el || !el.isConnected) return hide()
    tip.showPopover()
    place(el)
  }, delay)
}

addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'mouse' || owner?.contains(e.target as Node)) return
  const el = titled(e.target)
  if (el) show(el, DELAY)
  else hide()
})
addEventListener('pointerout', (e) => {
  if (owner && !owner.contains(e.relatedTarget as Node)) hide()
})
addEventListener('focusin', (e) => {
  const el = titled(e.target)
  if (el && (e.target as Element).matches(':focus-visible')) show(el, 0)
})
addEventListener('focusout', (e) => {
  if (owner?.contains(e.target as Node)) hide()
})
// Clicking, typing (a list rebuilt under the mouse), scrolling or zooming a map (viewer.ts) would leave it pointing at the wrong thing. A scroll
// only hides one already showing: its event lands a frame late, after the hover that a scroll into view brought
for (const type of ['pointerdown', 'keydown', 'wheel']) addEventListener(type, hide, true)
addEventListener(
  'scroll',
  () => {
    if (tip.matches(':popover-open')) hide()
  },
  true,
)
