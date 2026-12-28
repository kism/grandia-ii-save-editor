// The form: a window (fieldset) per group of FIELDS, a row per field
import { useComputed } from '@preact/signals'
import type { ComponentChildren } from 'preact'
import {
  canRecover,
  changed,
  dangerous,
  edit,
  eggHeld,
  fits,
  gameRules,
  hasMax,
  hideSpoilers,
  loaded,
  max,
  name,
  nameChanged,
  num,
  POSITION,
  recover,
  rename,
  reset,
  rowShows,
  setDangerous,
  setGameRules,
  showEverything,
  values,
  windowOf,
  windowShows,
} from '../editor'
import { saveEdited } from '../files'
import { BOOKS, CHARACTERS, EGGS, FIELDS, type Field, formatFrames, ITEMS, limit, SKILL_BONUS, SKILLS } from '../save'
import { language, t } from '../strings'
import { Digit } from './digit'
import { EquipmentButton } from './equipment'
import { menu, warned } from './menus'
import { NumberBox } from './number'
import { ItemIcon } from './picker'
import { PickupsButton } from './pickups'
import { AREA, locationOpen, placeName, ROOM, STORY_FIELD, storyLabel, storyOpen, ViewButton } from './places'
import { slotsOpen } from './slots'
import { Toolbar } from './toolbar'

// What each stat does (dump/gamefaqs, AJoshua's Battle FAQ)
const TIPS: Record<string, () => string> = {
  HP: () => t('At 0, this character falls'),
  MP: () => t('Spent on magic'),
  SP: () => t('Spent on moves, refilled by hitting and being hit'),
  Level: () => t('Rises with EXP. The stats below follow it, as in the game'),
  EXP: () => t('All the experience earned so far; it sets the level'),
  'Remaining EXP': () => t('Experience left to the next level'),
  'Skill Slots': () => t('How many skills can be equipped: one, and another every 10 levels, up to 6'),
  Strength: () => t('Damage dealt by physical attacks'),
  Vitality: () => t('Defense: less damage taken from physical attacks'),
  Agility: () => t('How fast the icon moves along the IP bar in battle, so how often this character acts'),
  Speed: () => t('How fast and how far this character runs in battle'),
  Magic: () => t('Power of magic: more damage, more healing'),
  Mentality: () => t('Magic defense: less damage taken from magic'),
}
// The field's own tooltip, and an item's the game's description of it. HP, MP and SP's also say the one skill that raises
// their max
const tipOf = (f: Field) => {
  const bonus = SKILL_BONUS[f.name as keyof typeof SKILL_BONUS]
  const tip = TIPS[f.name]?.() ?? t(ITEMS[`0x${f.offset.toString(16)}`]?.description ?? '')
  return bonus ? `${tip}\n${t('Max is before equipped {skill}', { skill: t(SKILLS[bonus.skill].name) })}` : tip
}

// A field's name on its row. Play time has it as h:mm:ss beside it
const rowText = (i: number) => {
  const f = FIELDS[i]
  if (f.frames && fits(i)) return t('{name} ({time})', { name: t(f.name), time: formatFrames(num(i)) })
  return t(f.name)
}

// Each egg's magic (18 spell slots) and each book's skills (6), from a button on its row
const RowButton = ({ f }: { f: Field }) => {
  const [n, open] =
    f.group === 'Eggs'
      ? [
          EGGS.findIndex((egg) => f.name === `${egg} Egg`),
          { group: 'Mana Egg Magic', kind: 'magic', title: t('{egg} magic', { egg: t(f.name) }) } as const,
        ]
      : [BOOKS.indexOf(f.name), { group: 'Skill Books', kind: 'skills', title: t(f.name) } as const]
  const text = f.group === 'Eggs' ? t('Magic') : t('Skills')
  return (
    <button
      type="button"
      class="row-open"
      aria-label={t('{item} {what}', { item: t(f.name), what: text.toLowerCase() })}
      onClick={() => {
        slotsOpen.value = { ...open, prefix: f.name, n }
      }}
    >
      {text}
    </button>
  )
}

// A field with a "Max" field after it (HP) shares its row, as "HP value / max". Both get their own names, as the label's
// would take in the slash and the values
const isMax = (i: number) => FIELDS[i].name.startsWith('Max ')
const Row = ({ i }: { i: number }) => {
  if (!rowShows(i)) return null
  const f = FIELDS[i]
  const paired = i + 1 < FIELDS.length && isMax(i + 1)
  const opens = f.group === 'Eggs' || f.group === 'Books'
  const item = ITEMS[`0x${f.offset.toString(16)}`]
  // Hard Mode always, books and eggs while game limits are on: a have-it-or-not checkbox. A save that holds more than
  // one keeps the number, so that shows as invalid, not clamped
  const box = limit(f, gameRules.value) === 1 && Number(values[i].value) <= 1
  const id = `field-${i}`
  // The row's own name where a button on it, or a second number, would join the label's
  const label = paired || opens ? t(f.name) : undefined
  const isChanged = [i, ...(paired ? [i + 1] : [])].some((k) => values[k].value !== loaded[k].value)
  const text = rowText(i)
  return (
    <label class={isChanged ? 'changed' : ''} title={tipOf(f) || undefined} for={box ? `${id}-box` : id}>
      {!!item?.icon && <ItemIcon icon={item.icon} />}
      {/* HP, MP and SP in the status screen's coloured letters, where the page's word is the game's (style.css .stat) */}
      {paired && text === f.name ? <span class={`stat stat-${f.name.toLowerCase()}`}>{text}</span> : text}
      {opens && <RowButton f={f} />}
      {paired ? (
        <span class="pair">
          <NumberBox i={i} id={id} label={label} />
          {/* As the status screen draws it, in the digits' grey (style.css .slash) */}
          <span class="slash">
            {' / '}
            <Digit c="/" />
          </span>
          <NumberBox i={i + 1} id={`field-${i + 1}`} label={t(FIELDS[i + 1].name)} />
        </span>
      ) : (
        <NumberBox i={i} id={id} label={label} hidden={box} />
      )}
      {box && (
        <input
          type="checkbox"
          id={`${id}-box`}
          aria-label={label}
          // An equipped egg isn't in the item count, but it is owned: ticked, and only unequipping changes that
          disabled={eggHeld(f)}
          checked={eggHeld(f) || values[i].value === '1'}
          onChange={(e) => edit(i, e.currentTarget.checked ? '1' : '0')}
        />
      )}
    </label>
  )
}

const PickerButton = (props: {
  children: ComponentChildren
  onClick: (e: { currentTarget: HTMLElement }) => void
  class?: string
  title?: string
  label?: string
  hidden?: boolean
}) => (
  <button
    type="button"
    class={`picker-open ${props.class ?? ''}`}
    title={props.title}
    aria-label={props.label}
    hidden={props.hidden}
    onClick={props.onClick}
  >
    {props.children}
  </button>
)

// Top right of every window, by its title. Reset shows while anything in the window differs from the loaded save, Recover
// while HP, MP or SP is below full. Both hide themselves, so focus then stays in the window
const Actions = ({ group, isChanged }: { group: string; isChanged: boolean }) => {
  const window = t(group)
  const hiding = (act: () => void) => (e: { currentTarget: HTMLElement }) => {
    const bar = e.currentTarget.parentElement
    act()
    setTimeout(() => bar?.querySelector<HTMLElement>('button:not([hidden])')?.focus())
  }
  return (
    <div class="window-actions">
      <PickerButton
        class="window-reset"
        title={t('Everything in this window back as loaded')}
        label={t('Reset {window}', { window })}
        hidden={!isChanged}
        onClick={hiding(() => reset(group))}
      >
        {t('Reset')}
      </PickerButton>
      {CHARACTERS.includes(group) && (
        <PickerButton
          class="window-recover"
          title={t(
            'HP, MP and SP full, as an inn leaves them: each max plus equipped Life Up, Magic Power or Special Power',
          )}
          label={t('Recover {window}', { window })}
          hidden={!canRecover(group)}
          onClick={hiding(() => recover(group))}
        >
          {t('Recover')}
        </PickerButton>
      )}
      {hasMax(group) && (
        <PickerButton
          title={t("Everything in this window at the game's limit")}
          label={t('Max {window}', { window })}
          onClick={() => max(group)}
        >
          {t('Max!')}
        </PickerButton>
      )}
    </div>
  )
}

// The save point's name, the room, and the story as the last point reached, named by the guide where it can be, and the room that
// sets it (only ever what the player has seen, so no spoiler)
const Metadata = () => (
  <>
    <label class={nameChanged.value ? 'changed' : ''}>
      <span>{t('Save Point Name')}</span>{' '}
      <input
        id="name"
        maxLength={32}
        pattern="[ -~]*"
        value={name.value}
        onInput={(e) => rename(e.currentTarget.value)}
      />
    </label>
    <label>
      <span>{t('Location')}</span> <output id="location">{placeName(num(AREA), num(ROOM))}</output>
    </label>
    <label title={t('The story is one counter that only goes up. Change it under Allow dangerous edits')}>
      <span>{t('Story')}</span> <output id="story">{storyLabel(num(STORY_FIELD))}</output>
    </label>
  </>
)

// Moving the player and the story only with dangerous edits; looking always
const MetadataButtons = () => (
  <div class="button-row">
    <ViewButton />
    <PickupsButton />
    {dangerous.value && (
      <>
        <button
          type="button"
          id="location-open"
          class="picker-open"
          onClick={() => {
            locationOpen.value = true
          }}
        >
          {t('Search locations')}
        </button>
        <button
          type="button"
          id="story-open"
          class="picker-open"
          onClick={() => {
            storyOpen.value = true
          }}
        >
          {t('Search story')}
        </button>
      </>
    )}
  </div>
)

// A character's Equipment, then Moves and Skills on a row under it
const CharacterButtons = ({ who }: { who: string }) => (
  <>
    <EquipmentButton who={who} />
    <div class="button-row">
      <PickerButton
        onClick={() => {
          const title = t("{who}'s moves", { who: t(who) })
          slotsOpen.value = { title, group: who, prefix: 'Move', kind: 'moves', n: CHARACTERS.indexOf(who) }
        }}
      >
        {t('Moves')}
      </PickerButton>
      <PickerButton
        onClick={() => {
          slotsOpen.value = { who }
        }}
      >
        {t('Skills')}
      </PickerButton>
    </div>
  </>
)

// The windows in order, each with its fields
const WINDOWS = Map.groupBy([...FIELDS.keys()], (i) => windowOf(FIELDS[i]))
const ORDER = [...new Set(['Metadata', ...WINDOWS.keys()])]
// Short ones next to each other share a cell of the grid, one under the other (style.css .stack), so a row as tall as a
// character's window leaves less empty. Always the same ones: filling the shortest column would move windows about
const STACKS = [
  ['Metadata', 'Currency'],
  ['Weapons', 'Armor'],
  ['Headgear', 'Footwear'],
]
const CELLS = ORDER.filter((group) => !STACKS.some(([, under]) => group === under)).map(
  (group) => STACKS.find(([top]) => group === top) ?? [group],
)

const Window = ({ group }: { group: string }) => {
  const isChanged = useComputed(
    () => changed.value.some((i) => windowOf(FIELDS[i]) === group) || (group === 'Metadata' && nameChanged.value),
  ).value
  const n = CHARACTERS.indexOf(group)
  return (
    <fieldset data-group={group} hidden={!windowShows(group)} class={isChanged ? 'changed' : ''}>
      <legend
        // The character's portrait from the game (style.css)
        data-face={n >= 0 ? group.toLowerCase().replace(' ', '-') : undefined}
        // and the name as the game draws it, row n of /ui/names.png; King Roan, who has none, keeps the text, and so does a
        // Japanese page, as they're the English names
        style={n >= 0 && n < 6 && language !== 'ja' ? { '--name-row': String(n) } : undefined}
      >
        {t(group)}
      </legend>
      <Actions group={group} isChanged={isChanged} />
      {group === 'Metadata' && <Metadata />}
      {WINDOWS.get(group)?.map((i) => !isMax(i) && !POSITION.includes(i) && <Row key={i} i={i} />)}
      {group === 'Metadata' && (
        <div class="position">
          {POSITION.map((i) => (
            <Row key={i} i={i} />
          ))}
        </div>
      )}
      {n >= 0 && <CharacterButtons who={group} />}
      {group === 'Metadata' && <MetadataButtons />}
    </fieldset>
  )
}

// An option's detail is its label's tooltip; on the checkbox too, so screen readers say it, and on its name, for the note
// touch screens show instead (style.css)
const Option = (props: {
  id: string
  text: string
  title: string
  checked: boolean
  disabled?: boolean
  onChange: (on: boolean) => void
}) => (
  <label class="option" title={props.title}>
    <input
      type="checkbox"
      id={props.id}
      title={props.title}
      checked={props.checked}
      disabled={props.disabled}
      onChange={(e) => props.onChange(e.currentTarget.checked)}
    />{' '}
    <span data-note={props.title}>{props.text}</span>
  </label>
)
const Options = () => (
  <div class="options">
    <Option
      id="show-everything"
      text={t('Show everything')}
      title={t("Show every item, not just the useful ones, and characters who aren't in the party")}
      checked={showEverything.value}
      onChange={(on) => {
        showEverything.value = on
      }}
    />
    <Option
      id="hide-spoilers"
      text={t('Hide spoilers')}
      title={t("Hide characters you haven't met yet")}
      checked={hideSpoilers.value}
      onChange={(on) => {
        hideSpoilers.value = on
      }}
    />
    <Option
      id="dangerous"
      text={t('Allow dangerous edits')}
      title={t('Lets you change location and story, and untick Game rules. Can leave the game stuck')}
      checked={dangerous.value}
      onChange={(on) => {
        setDangerous(on)
        // Ticking it says what it risks, once
        if (on && !warned.value) menu.value = 'dangerous'
      }}
    />
    <Option
      id="game-rules"
      text={t('Game rules')}
      title={t(
        "The game's limits: stats, books and eggs, equipment, moves, magic and skills, and EXP following Level. Untick under Allow dangerous edits to lift them",
      )}
      checked={gameRules.value}
      disabled={!dangerous.value}
      onChange={setGameRules}
    />
  </div>
)

export const Form = () => (
  <form
    id="editor"
    onSubmit={(e) => {
      e.preventDefault()
      saveEdited()
    }}
  >
    <Options />
    <Toolbar groups={ORDER} />
    {CELLS.map((cell) => {
      const windows = cell.map((group) => <Window key={group} group={group} />)
      return cell.length > 1 ? (
        <div key={cell[0]} class="stack">
          {windows}
        </div>
      ) : (
        windows
      )
    })}
  </form>
)
