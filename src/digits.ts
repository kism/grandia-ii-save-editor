// Numbers as the game draws them, and the - and + beside them
import { make, setInput } from './dom'

// One cell of /ui/digits.png, the game's tall grey digits, in DIGIT_CELLS order (digitSprites, style.css .digits i)
export const DIGIT_CELLS = 'x0123456789+-/'
export const digitCell = (cell: number) => {
  const i = make('i')
  i.style.setProperty('--cell', String(cell))
  return i
}

// Whole numbers as the game's menus draw them, right-aligned in its tall grey digits (digitCell), item counts led by
// its x ("x99"). Sprites in the page over the input's see-through text, so they scroll with it rather than being drawn
// on bitmapText.ts's canvas. data-digits marks an input showing them (style.css); anything else (being typed: "", "-",
// "1e") shows as text. Values set from code fire no event, so the input's own value setter redraws them too.
// A move, magic or skill level (data-stars) shows as the magic and skill menus do: a star a level, the fifth with
// "MAX" (/ui/star.png, star-max.png), and 0 as a white -. Past 5 (Game rules off), digits again
const sprite = (className: string) => make('i', { className })
const digitSprites = (input: HTMLInputElement, gameRules: HTMLInputElement) => {
  const sprites = make('span', { className: 'digits', ariaHidden: 'true' })
  const show = () => {
    // An item count as the item menu shows it: its x, then the number right-aligned in two digits ("x 5", "x14")
    const value = input.dataset.prefix ? input.value.padStart(2, ' ') : input.value
    const text = /^\d+$/.test(input.value) ? (input.dataset.prefix ?? '') + value : ''
    input.toggleAttribute('data-digits', text !== '')
    if (sprites.dataset.shown === text) return
    sprites.dataset.shown = text
    const level = input.dataset.stars !== undefined && /^[0-5]$/.test(text) ? Number(text) : -1
    if (level === 0) sprites.replaceChildren(Object.assign(digitCell(DIGIT_CELLS.indexOf('-')), { className: 'none' }))
    else if (level > 0)
      sprites.replaceChildren(...Array.from({ length: level }, (_, i) => sprite(i === 4 ? 'star-max' : 'star')))
    else
      sprites.replaceChildren(
        ...[...text].map((c) => (c === ' ' ? sprite('blank') : digitCell(DIGIT_CELLS.indexOf(c)))),
      )
  }
  const own = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value') as PropertyDescriptor
  Object.defineProperty(input, 'value', {
    get: () => own.get?.call(input),
    set: (v: string) => {
      own.set?.call(input, v)
      show()
    },
  })
  input.addEventListener('input', show)
  // With game limits a level isn't typed (style.css): only - +, or the arrow and page keys. Chrome reports their steps
  // as typing ("insertText 2"), so what tells them apart is the key that was pressed
  let stepping = false
  input.addEventListener('keydown', (e) => {
    stepping = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(e.key)
  })
  input.addEventListener('beforeinput', (e) => {
    if (input.dataset.stars !== undefined && gameRules.checked && !stepping) e.preventDefault()
  })
  show()
  return sprites
}

// The game font's - and + beside each whole-number input, in place of the browser's spin buttons (style.css hides
// those and draws these, as CSS content so the label's text stays just the name; boring.css hides these instead).
// Stepped as if typed, so limits, the EXP link and change marks follow; held, they repeat. Out of the tab order and hidden from screen
// readers: the input itself is still a spin button, arrow keys included. Also the pickers' level boxes (openSlots).
// gameRules: the "Game rules" checkbox, read as each key is typed (digitSprites)
export const spinButtons = (input: HTMLInputElement, gameRules: HTMLInputElement) => {
  const spin = make('span', { className: 'spin' })
  const step = (by: 1 | -1) => {
    const button = make('button', {
      type: 'button',
      className: `spin-step ${by > 0 ? 'up' : 'down'}`,
      tabIndex: -1,
      ariaHidden: 'true',
    })
    const once = () => {
      if (input.readOnly) return
      if (by > 0) input.stepUp()
      else input.stepDown()
      setInput(input, input.value)
    }
    // Held: one step at once, then after a pause repeating, a little faster each time. Captured, so it stops on
    // release wherever the pointer is
    let timer: ReturnType<typeof setTimeout> | undefined
    button.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return
      button.setPointerCapture(e.pointerId)
      once()
      let delay = 120
      const repeat = () => {
        once()
        delay = Math.max(30, delay * 0.9)
        timer = setTimeout(repeat, delay)
      }
      timer = setTimeout(repeat, 400)
    })
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      button.addEventListener(type, () => clearTimeout(timer))
    return button
  }
  input.replaceWith(spin)
  spin.append(input, digitSprites(input, gameRules), step(-1), step(1))
  return spin
}
