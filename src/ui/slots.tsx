// Moves, Mana Egg magic and skill books: slots, each an ability (save.ts ABILITIES or SKILLS) chosen from a list, and its
// level. They stand in for fields the form doesn't show. A character's equipped skills use the same window, one list each
import { signal } from '@preact/signals'
import { useState } from 'preact/hooks'
import { edit, gameRules, index, num, values } from '../editor'
import { ABILITIES, abilityOptions, BOOK_RECORD, BOOKS, CHARACTERS, FIELDS, SKILLS } from '../save'
import { t } from '../strings'
import { NumberBox } from './number'
import { onListScroll, Picker } from './picker'

type Abilities = { title: string; group: string; prefix: string; kind: 'moves' | 'magic' | 'skills'; n: number }
export const slotsOpen = signal<Abilities | { who: string }>()

type Choice = { value: string; text: string; title?: string; disabled?: boolean }
const Select = (props: { label: string; choices: Choice[]; value: string; onChange: (value: string) => void }) => {
  const { label, value, onChange } = props
  // The current value too, if it isn't one of them
  const choices = props.choices.some((c) => c.value === value)
    ? props.choices
    : [...props.choices, { value, text: t('Unknown ({value})', { value }) }]
  return (
    <select
      aria-label={label}
      value={value}
      disabled={choices.length === 1}
      onChange={(e) => onChange(e.currentTarget.value)}
    >
      {choices.map((c) => (
        <option key={c.value} value={c.value} title={c.title} disabled={c.disabled} selected={c.value === value}>
          {c.text}
        </option>
      ))}
    </select>
  )
}

// With game limits, a slot's list holds just the ability the game puts there, so it is shown but can't change (and one the
// game wouldn't put there is labelled as such). Without, any ability of the kind
const AbilitySlots = ({ group, prefix, kind, n }: Abilities) => {
  const names: Record<string, { name: string; description: string }> = kind === 'skills' ? SKILLS : ABILITIES
  const label = (a: number) => (a ? t(names[a]?.name ?? t('Unknown ({value})', { value: a })) : t('None'))
  const slots = FIELDS.flatMap((f, i) =>
    f.group === group && f.picker && f.name.startsWith(`${prefix} `) && !f.name.endsWith(' Level') ? [i] : [],
  )
  return slots.map((i, j) => {
    const { name } = FIELDS[i]
    const options = abilityOptions(kind, n, j, gameRules.value)
    const choices = options.map((a) => ({ value: String(a), text: label(a), title: t(names[a]?.description ?? '') }))
    if (!options.includes(num(i)))
      choices.push({ value: values[i].value, text: t("{name} (not the game's)", { name: label(num(i)) }), title: '' })
    return (
      <div class="slot-row">
        <Select label={t(name)} choices={choices} value={values[i].value} onChange={(v) => edit(i, v)} />
        {t('Lv')}
        <NumberBox i={index(group, `${name} Level`)} label={t('{name} level', { name: t(name) })} />
      </div>
    )
  })
}

const skillSlots = CHARACTERS.flatMap((who) =>
  Array.from({ length: 6 }, (_, j) => ({
    who,
    j,
    book: index(who, `Skill ${j + 1} Book`),
    which: index(who, `Skill ${j + 1}`),
  })),
)
// An empty slot's "which" byte may be anything
const held = (s: (typeof skillSlots)[number]) =>
  num(s.book) ? `${values[s.book].value}:${values[s.which].value}` : '0:0'

// A character's six equipped skills: each a book slot and which of the book's skills, picked together from every book's
// skills (with game limits, only those learned: level 1 or more). With game limits, only the first Skill Slots slots: the
// game ignores the rest (neither shows nor uses them, but keeps them when it saves). A later slot holding a skill still
// shows, so it can be emptied. And each book's skill goes to one slot of one character (the same skill from another book is
// a separate one): one held elsewhere is disabled, saying whose it is, unless it's the slot's own
const EquippedSkills = ({ who }: { who: string }) => {
  const unlocked = num(index(who, 'Skill Slots'))
  // As it opens, so a slot doesn't vanish as it's emptied
  const [shown] = useState(() =>
    skillSlots.filter((s) => s.who === who && (s.j < unlocked || !gameRules.value || num(s.book))),
  )
  const skills = BOOKS.flatMap((book, b) =>
    Array.from({ length: 6 }, (_, j) => {
      const skill = SKILLS[values[index('Skill Books', `${book} ${j + 1}`)].value]
      const level = num(index('Skill Books', `${book} ${j + 1} Level`))
      if (!skill || !(level > 0 || !gameRules.value)) return []
      const text = t('{skill} Lv {level} ({book})', { skill: t(skill.name), level, book: t(book) })
      return [{ value: `${BOOK_RECORD + b}:${j}`, text, title: t(skill.description) }]
    }).flat(),
  )
  return shown.map((slot) => {
    const choices = skills.map((c) => {
      const other = skillSlots.find((s) => s !== slot && held(s) === c.value)
      if (!other) return c
      const holder = other.who === who ? t('Skill {n}', { n: other.j + 1 }) : t("{who}'s", { who: t(other.who) })
      const text = t('{skill}, {holder}', { skill: c.text, holder })
      return { ...c, text, disabled: gameRules.value && held(slot) !== c.value }
    })
    return (
      <div class="slot-row" key={slot.j}>
        <Select
          label={t('Skill {n}', { n: slot.j + 1 })}
          choices={[{ value: '0:0', text: t('None') }, ...choices]}
          value={held(slot)}
          onChange={(v) => {
            const [book, which] = v.split(':')
            edit(slot.book, book)
            edit(slot.which, which)
          }}
        />
        {slot.j >= unlocked && ` ${t('unused: past Skill Slots')}`}
      </div>
    )
  })
}

// Narrow for an egg's or a book's (short names, one level each: style.css .narrow); full width for moves and equipped
// skills, whose lists run longer
export const SlotsWindow = () => {
  const now = slotsOpen.value
  const abilities = now && 'kind' in now ? now : undefined
  return (
    <Picker
      id="slots"
      title={!now ? t('Moves') : 'kind' in now ? now.title : t("{who}'s skills", { who: t(now.who) })}
      class={abilities && abilities.kind !== 'moves' ? 'narrow' : ''}
      open={!!now}
      onClose={() => {
        slotsOpen.value = undefined
      }}
    >
      {() => (
        <div id="slots-list" class="picker-list" onScroll={onListScroll}>
          {now && ('kind' in now ? <AbilitySlots {...now} /> : <EquippedSkills who={now.who} />)}
        </div>
      )}
    </Picker>
  )
}
