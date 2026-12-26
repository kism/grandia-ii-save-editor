/** @jsxImportSource preact */
// (above: vite.config.ts's own bundler, which loads this file, doesn't read tsconfig.json's)
// What a bundled save's row says, the same in the editor's Saves window (ui/saves.tsx) and, as plain HTML, on /saves
// (scripts/saves-page.tsx): "save point · story event" (the event without its place, which the save point already says), play
// time and Ryudo's level, then the party as the battle meter's heads, the location as the location search words it, and
// the money. A .saves-row lines the four up (style.css). Runs in Node too, so no DOM
import type { ComponentChildren } from 'preact'
import { CHARACTERS, formatFrames, hex, roomName, storyPoint } from './save.ts'
import { language, t } from './strings.ts'
import { Digit } from './ui/digit.tsx'

export type SaveInfo = {
  point: string
  frames: number
  story: number
  level: number
  gold: number
  special: number
  magic: number
  area: number
  room: number
  party: string[]
}

const storyEvent = (at: number) => {
  const point = storyPoint(at)
  if (!point) return t('Before the story')
  const event = point.event ?? t('A scene')
  return point.exact ? event : t('After: {event}', { event })
}

// An amount as the game's Power Up menu shows money: its tall grey digits with the label (public/ui/money-*.png)
// against the last. The number stays as text, for screen readers and the boring look (style.css hides it)
const Money = ({ amount, label, name }: { amount: number; label: string; name: string }) => (
  <span class="money-amount">
    <span class="money-text">{`${amount.toLocaleString(language)} `}</span>
    <span class="money-digits" aria-hidden="true">
      {[...String(amount)].map((c) => (
        <Digit c={c} />
      ))}
    </span>
    <span class={`money money-${label}`} role="img" aria-label={t(name)} />
  </span>
)

// title: what /saves calls the save, ahead of its save point. children: its links there, at the end of the second line
type Props = { save: SaveInfo; title?: string; children?: ComponentChildren }
export const SaveCells = ({ save, title, children }: Props) => {
  const name = roomName(save.area, save.room)
  return (
    <>
      <span>
        {[title, name ? t(name) : save.point, storyEvent(save.story)].filter((part) => part !== undefined).join(' · ')}
      </span>
      <span>{formatFrames(save.frames)}</span>
      <span>{save.level}</span>
      <span class="saves-more">
        {save.party.map((c) => (
          <span class="party-icon" title={t(c)} style={{ '--i': String(CHARACTERS.indexOf(c)) }} />
        ))}
        <span>{`(${save.area}:${save.room}, ${hex(save.area)}:${hex(save.room)})`}</span>
        <Money amount={save.gold} label="g" name="Gold" />
        <Money amount={save.special} label="sc" name="Special Coins" />
        <Money amount={save.magic} label="mc" name="Magic Coins" />
        {children}
      </span>
    </>
  )
}
