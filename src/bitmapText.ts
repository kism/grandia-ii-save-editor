// Draws all text from the game font's glyph atlases (public/ui/Grandia24*, scripts/extract-assets.py) on a canvas over
// the page, so no browser smoothing or sub-pixel placement can soften it. The real text stays in the DOM in the
// matching WOFF, made invisible with -webkit-text-fill-color, so selection, copy, find, screen readers and the caret
// still work; each character is drawn where the browser laid out that invisible character.
// Ported from subnet-calculator's src/bitmapText.ts, minus its Motif stipple and per-size atlases, plus text-shadow.
// Always on with the game theme; look.ts stops it for boring.css.

// In font pixels: where it is in its atlas, its size, and how it sits on the pen position and baseline
type Glyph = [x: number, y: number, width: number, height: number, left: number, ascent: number, advance: number]
interface Metrics {
  ascent: number
  descent: number
  // Keyed by char code
  glyphs: Record<string, Glyph>
}

const SIZE = 24 // the atlas's font pixels per em

const canvas = document.createElement('canvas')
canvas.id = 'bitmap-text'
const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
let metrics: { ascent: number; descent: number; glyphs: Record<string, { at: Glyph; atlas: number }> }
let images: HTMLImageElement[]
// A colour's tint of each atlas, in the order start() loads them
type Tint = HTMLCanvasElement[]
const tints: Record<string, Tint> = {}

const usesAtlas = (style: CSSStyleDeclaration) => style.fontFamily.startsWith('Grandia')

// The atlases in one colour (white glyphs recoloured with source-in), cached per colour
function tinted(colour: string): Tint {
  tints[colour] ??= images.map((image) => {
    const tint = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
    const t = tint.getContext('2d') as CanvasRenderingContext2D
    t.drawImage(image, 0, 0)
    t.globalCompositeOperation = 'source-in'
    t.fillStyle = colour
    t.fillRect(0, 0, tint.width, tint.height)
    return tint
  })
  return tints[colour]
}

// style.css's --text-shadow, "<x>px <y>px <colour>". Read from the variable because .bitmap-text turns the real
// text-shadow off: the browser would still paint it under the see-through text
type Shadow = { x: number; y: number; colour: string } | undefined
function shadowOf(style: CSSStyleDeclaration): Shadow {
  const m = /^(-?[\d.]+)px (-?[\d.]+)px (.+)$/.exec(style.getPropertyValue('--text-shadow').trim())
  return m ? { x: Number(m[1]), y: Number(m[2]), colour: m[3] } : undefined
}

// One glyph with its pen position and the top of its line box in CSS pixels. Its origin is snapped to a whole device
// pixel and it's scaled without smoothing, so it's always hard-edged; at 1x/2x every font pixel is a whole block,
// while fractional scaling (1.25x...) makes some pixels a device pixel wider rather than letting it blur
function glyph(tint: Tint, char: string, x: number, top: number, scale: number): number {
  const g = metrics.glyphs[char.charCodeAt(0)]
  if (!g) return 0
  const [ax, ay, w, h, left, ascent, advance] = g.at
  if (w && h) {
    const px = scale * devicePixelRatio
    // Baseline on a whole CSS pixel first, as Chrome places its own text (measured at 2x), so at whole ratios the
    // glyphs land exactly where the WOFF's would
    const baseline = Math.round(Math.round(top + metrics.ascent * scale) * devicePixelRatio)
    const gx = Math.round(x * devicePixelRatio + left * px)
    const gy = Math.round(baseline - ascent * px)
    ctx.drawImage(tint[g.atlas], ax, ay, w, h, gx, gy, Math.round(w * px), Math.round(h * px))
  }
  return advance * scale
}

// A run of glyphs placed by draw(x, i), first in the shadow colour shifted by its offset, then in the text colour
function withShadow(shadow: Shadow, colour: string, draw: (tint: Tint, dx: number, dy: number) => void) {
  if (shadow) draw(tinted(shadow.colour), shadow.x, shadow.y)
  draw(tinted(colour), 0, 0)
}

// The real text is see-through, so ::selection's colour never reaches the glyphs: selected characters get this instead
// (style.css --gold)
const SELECTED = '#f8d850'

function selectedRanges(): Range[] {
  const sel = getSelection()
  const ranges: Range[] = []
  if (sel && !sel.isCollapsed) for (let i = 0; i < sel.rangeCount; i++) ranges.push(sel.getRangeAt(i))
  return ranges
}

// Until the WOFF arrives the invisible text is laid out in the fallback font, so glyphs would land in the wrong
// places; leave it blank instead, as browsers do with text whose web font is still loading. By the text itself, as
// Japanese has a WOFF of its own (style.css unicode-range)
const fontLoaded = (style: CSSStyleDeclaration, text: string) =>
  document.fonts.check(`${style.fontWeight} ${style.fontSize} ${style.fontFamily}`, text)

// An opaque element marked data-covers-text (the editor's sticky toolbar) hides what scrolls under it, but this canvas
// sits above everything: skip what it covers, unless that is the cover's own text
let covers: { el: Element; rect: DOMRect }[] = []
const covered = (el: Element, r: DOMRect) =>
  covers.some(
    ({ el: c, rect }) =>
      !c.contains(el) && r.bottom > rect.top && r.top < rect.bottom && r.right > rect.left && r.left < rect.right,
  )

function drawTextNodes(): void {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  const selected = selectedRanges()
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? ''
    const parent = node.parentElement
    // A modal <dialog> or a popover (the tooltip) sits above this canvas and shows its own text (style.css), as does
    // anything marked data-own-text (the rainbow Download)
    if (!text.trim() || !parent || parent.closest('script, style, dialog, [popover], [data-own-text]')) continue
    const style = getComputedStyle(parent)
    if (style.visibility !== 'visible' || !usesAtlas(style) || !fontLoaded(style, text)) continue
    const scale = parseFloat(style.fontSize) / SIZE
    // Character boxes first, so the shadow pass and the text pass place glyphs identically
    const chars: { i: number; rect: DOMRect; selected: boolean }[] = []
    for (let i = 0; i < text.length; i++) {
      if (text[i] === ' ' || text[i] === '\n') continue
      range.setStart(node, i)
      range.setEnd(node, i + 1)
      const rect = range.getClientRects()[0]
      // A character is selected when both its edges are inside a selection range
      const isSelected = selected.some((s) => s.comparePoint(node, i) === 0 && s.comparePoint(node, i + 1) === 0)
      if (rect && !covered(parent, rect)) chars.push({ i, rect, selected: isSelected })
    }
    // Inside a list that scrolls in the page (data-clips-text, main.ts's SAVES list), only what shows through it
    const clip = parent.closest('[data-clips-text]')?.getBoundingClientRect()
    ctx.save()
    if (clip) {
      ctx.beginPath()
      ctx.rect(
        clip.left * devicePixelRatio,
        clip.top * devicePixelRatio,
        clip.width * devicePixelRatio,
        clip.height * devicePixelRatio,
      )
      ctx.clip()
    }
    withShadow(shadowOf(style), style.color, (tint, dx, dy) => {
      const selectedTint = dx || dy ? tint : tinted(SELECTED)
      for (const c of chars)
        glyph(c.selected ? selectedTint : tint, text[c.i], c.rect.left + dx, c.rect.top + dy, scale)
    })
    ctx.restore()
  }
}

// Input values aren't text nodes: lay them out from the content box, vertically centred like the browser does
function drawInputs(): void {
  const n = (s: string) => parseFloat(s) || 0
  // Not numbers showing the game's digits (digits.ts digitSprites), whose own text is see-through
  for (const el of document.querySelectorAll<HTMLInputElement>(
    'input:not([type=file], [type=checkbox], [data-digits])',
  )) {
    const text = el.value || el.placeholder
    const r = el.getBoundingClientRect()
    if (!text || !r.width || el.closest('dialog') || covered(el, r)) continue
    const style = getComputedStyle(el)
    if (!usesAtlas(style) || !fontLoaded(style, text)) continue
    const scale = parseFloat(style.fontSize) / SIZE
    const colour = el.value ? style.color : getComputedStyle(el, '::placeholder').color
    const left = r.left + n(style.borderLeftWidth) + n(style.paddingLeft)
    const top = r.top + n(style.borderTopWidth) + n(style.paddingTop)
    const width = r.right - n(style.borderRightWidth) - n(style.paddingRight) - left
    const height = r.bottom - n(style.borderBottomWidth) - n(style.paddingBottom) - top
    const dpr = devicePixelRatio
    ctx.save()
    ctx.beginPath()
    ctx.rect(left * dpr, top * dpr, width * dpr, height * dpr)
    ctx.clip()
    const lineTop = top + (height - (metrics.ascent + metrics.descent) * scale) / 2
    // Text selected inside the focused input (selectionStart/End, in UTF-16 units like the loop index)
    const focused = el.value && document.activeElement === el
    const start = focused ? (el.selectionStart ?? 0) : 0
    const end = focused ? (el.selectionEnd ?? 0) : 0
    withShadow(shadowOf(style), colour, (tint, dx, dy) => {
      const selectedTint = dx || dy ? tint : tinted(SELECTED)
      let x = left - el.scrollLeft + dx
      for (let i = 0; i < text.length; i++)
        x += glyph(i >= start && i < end ? selectedTint : tint, text[i], x, lineTop + dy, scale)
    })
    ctx.restore()
  }
}

function draw(): void {
  const dpr = devicePixelRatio
  const width = Math.round(innerWidth * dpr)
  const height = Math.round(innerHeight * dpr)
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
    // Shown at exactly its device-pixel size: at a fractional ratio innerWidth px would be a hair off the rounded
    // backing size and the browser would resample, smearing every glyph
    canvas.style.width = `${width / dpr}px`
    canvas.style.height = `${height / dpr}px`
  }
  ctx.clearRect(0, 0, width, height)
  ctx.imageSmoothingEnabled = false
  covers = [...document.querySelectorAll('[data-covers-text]')].map((el) => ({ el, rect: el.getBoundingClientRect() }))
  drawTextNodes()
  drawInputs()
}

let pending = false
function schedule(): void {
  if (pending || !on) return
  pending = true
  requestAnimationFrame(() => {
    pending = false
    draw()
  })
}

// While the page scrolls, the browser's own text shows instead: the canvas is fixed and redrawn on the main thread, so
// it trails the compositor's scrolling (worst with trackpad momentum), and moving text doesn't look soft anyway. The
// glyphs land where the WOFF's do, so swapping back once scrolling stops only sharpens it.
// ponytail: a 150ms quiet spell counts as stopped; a canvas that scrolls with the page would avoid the swap
let settling: ReturnType<typeof setTimeout> | undefined
function onScroll(e: Event): void {
  // An input or list scrolling inside the page: redraw as before
  if (e.target !== document) {
    schedule()
    return
  }
  if (!on) return
  canvas.hidden = true
  document.documentElement.classList.remove('bitmap-text')
  clearTimeout(settling)
  settling = setTimeout(() => {
    if (!on) return
    draw()
    canvas.hidden = false
    document.documentElement.classList.add('bitmap-text')
  }, 150)
}

let on = false
let loaded: Promise<void> | undefined
let hooked = false

// Only hide the real text once the atlas has loaded, so a failure leaves the WOFF text showing
export async function start(): Promise<void> {
  on = true
  loaded ??= (async () => {
    // The Latin atlas (ASCII and the PC's French and German letters), and for a Japanese page (strings.ts sets <html
    // lang>) a second one of its 2000 glyphs. Each glyph remembers which it's in
    const paths = ['/ui/Grandia24', ...(document.documentElement.lang === 'ja' ? ['/ui/Grandia24-ja'] : [])]
    const atlases = await Promise.all(
      paths.map(async (path) => {
        const image = Object.assign(new Image(), { src: `${path}.png` })
        const [meta] = await Promise.all([
          fetch(`${path}.json`).then((r) => r.json() as Promise<Metrics>),
          image.decode(),
        ])
        return { image, meta }
      }),
    )
    images = atlases.map((a) => a.image)
    const { ascent, descent } = atlases[0].meta
    metrics = { ascent, descent, glyphs: {} }
    // The first atlas holding a character draws it
    atlases.forEach(({ meta }, atlas) => {
      for (const [code, at] of Object.entries(meta.glyphs)) metrics.glyphs[code] ??= { at, atlas }
    })
  })()
  await loaded
  if (!on) return // stopped while the atlas was loading
  document.body.appendChild(canvas)
  document.documentElement.classList.add('bitmap-text')
  if (!hooked) {
    hooked = true
    new MutationObserver((mutations) => {
      if (mutations.some((m) => m.target !== canvas)) schedule()
    }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true })
    for (const type of ['input', 'keydown', 'keyup', 'mouseup', 'focusin', 'focusout', 'resize', 'select'])
      addEventListener(type, schedule, true)
    addEventListener('scroll', onScroll, true)
    document.addEventListener('selectionchange', schedule)
    document.fonts.addEventListener('loadingdone', schedule)
    document.fonts.ready.then(schedule)
  }
  schedule()
}

// Back to the browser's WOFF text. The listeners stay, but schedule() does nothing while off
export function stop(): void {
  on = false
  clearTimeout(settling)
  canvas.hidden = false
  canvas.remove()
  document.documentElement.classList.remove('bitmap-text')
}
