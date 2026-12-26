// A field's number as the game draws it, with - and + beside it
import { useLayoutEffect, useRef } from 'preact/hooks'
import { edit, gameRules, problem, readOnly, values } from '../editor'
import { CHARACTERS, FIELDS, ITEMS, limit } from '../save'
import { t } from '../strings'
import { Digit } from './digit'

// Whole numbers as the game's menus draw them, right-aligned in its tall grey digits, item counts led by its x and
// right-aligned in two digits ("x 5", "x14"). Sprites in the page over the input's see-through text, so they scroll with
// it rather than being drawn on bitmapText.ts's canvas.
// A move, magic or skill level (stars) shows as the magic and skill menus do: a star a level, the fifth with "MAX"
// (/ui/star.png, star-max.png), and 0 as a white -. Past 5 (Game rules off), digits again
const Digits = ({ value, item, stars }: { value: string; item: boolean; stars: boolean }) => {
  if (!/^\d+$/.test(value)) return <span class="digits" aria-hidden="true" />
  const level = stars && /^[0-5]$/.test(value) ? Number(value) : -1
  return (
    <span class="digits" aria-hidden="true">
      {level === 0 ? (
        <Digit c="-" class="none" />
      ) : level > 0 ? (
        Array.from({ length: level }, (_, i) => <i class={i === 4 ? 'star-max' : 'star'} />)
      ) : (
        [...(item ? `x${value.padStart(2, ' ')}` : value)].map((c) =>
          c === ' ' ? <i class="blank" /> : <Digit c={c} />,
        )
      )}
    </span>
  )
}

// The game font's - and + beside each whole-number input, in place of the browser's spin buttons (style.css hides those
// and draws these, as CSS content so the label's text stays just the name; boring.css hides these instead). Out of the tab
// order and hidden from screen readers: the input itself is still a spin button, arrow keys included. Held: one step at
// once, then after a pause repeating, a little faster each time. Captured, so it stops on release wherever the pointer is
const Step = ({ by, once }: { by: 1 | -1; once: (by: 1 | -1) => void }) => {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const stop = () => clearTimeout(timer.current)
  useLayoutEffect(() => stop, [])
  return (
    <button
      type="button"
      class={`spin-step ${by > 0 ? 'up' : 'down'}`}
      tabIndex={-1}
      aria-hidden="true"
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        once(by)
        let delay = 120
        const repeat = () => {
          once(by)
          delay = Math.max(30, delay * 0.9)
          timer.current = setTimeout(repeat, delay)
        }
        timer.current = setTimeout(repeat, 400)
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
    />
  )
}

// Money's SC, MC or G after the amount, as the Power Up menu draws it (style.css .spin > .money)
const MONEY: Record<string, string> = { 'Special Coins': 'sc', 'Magic Coins': 'mc', Gold: 'g' }

// Field i's box: in the form with its id, and again in the windows that set a level. label: its name where it isn't in a
// <label> that is just its name. The box keeps the browser's own checks (limits, setCustomValidity), which block a
// download and word the reason. hidden: under a checkbox (form.tsx), still the value
export const NumberBox = (props: { i: number; id?: string; label?: string; hidden?: boolean }) => {
  const { i, id, label, hidden } = props
  const f = FIELDS[i]
  const input = useRef<HTMLInputElement>(null)
  // The key pressed is what tells a step from typing: Chrome reports the arrow keys' steps as "insertText 2"
  const stepping = useRef(false)
  const value = values[i].value
  const max = String(limit(f, gameRules.value))
  const why = problem(i)
  useLayoutEffect(() => input.current?.setCustomValidity(why), [why])
  const whole = f.type !== 'f32'
  const item = `0x${f.offset.toString(16)}` in ITEMS
  const stars = !!f.picker && f.name.endsWith(' Level')
  const box = (
    <input
      ref={input}
      id={id}
      type="number"
      hidden={hidden}
      min={String(f.min ?? 0)}
      max={max}
      // A float keeps every digit it was read with, so an untouched one writes back byte for byte
      step={whole ? '1' : 'any'}
      required
      readOnly={readOnly(i)}
      aria-label={label}
      value={value}
      data-stars={stars ? '' : undefined}
      // Room for the digits' x (style.css)
      data-prefix={item ? 'x' : undefined}
      data-digits={whole && /^\d+$/.test(value) ? '' : undefined}
      // Sized to the widest value it can hold (style.css): 2 digits for items, 7 for gold, 10 for positions
      style={{ '--digits': whole ? String(max.length) : '10' }}
      onInput={(e) => edit(i, e.currentTarget.value)}
      onKeyDown={(e) => {
        stepping.current = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(e.key)
      }}
      // With game limits a level isn't typed (style.css): only - +, or the arrow and page keys
      onBeforeInput={(e) => {
        if (stars && gameRules.value && !stepping.current) e.preventDefault()
      }}
    />
  )
  if (!whole) return box
  // Stepped as if typed, so limits, the EXP link and change marks follow
  const once = (by: 1 | -1) => {
    const el = input.current
    if (!el || el.readOnly) return
    if (by > 0) el.stepUp()
    else el.stepDown()
    edit(i, el.value)
  }
  return (
    <span class="spin">
      {box}
      <Digits value={value} item={item} stars={stars} />
      <Step by={-1} once={once} />
      <Step by={1} once={once} />
      {f.group === 'Currency' && MONEY[f.name] && <i class={`money money-${MONEY[f.name]}`} aria-hidden="true" />}
    </span>
  )
}

// A field's name out of its window: a character's says whose
export const fieldName = (i: number) => {
  const { group, name } = FIELDS[i]
  return CHARACTERS.includes(group) ? t('{who} {field}', { who: t(group), field: t(name) }) : t(name)
}
