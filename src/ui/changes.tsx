// Changes (n): each edited field as loaded -> now, with its own Reset
import { signal } from '@preact/signals'
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks'
import {
  changed,
  edits,
  index,
  loaded,
  loadedName,
  name,
  nameChanged,
  picked,
  putBack,
  rename,
  resetField,
  values,
} from '../editor'
import { PLACES } from '../pickups'
import { ABILITIES, AREAS, BOOK_RECORD, BOOKS, FIELDS, itemByRecord, roomName, SKILLS } from '../save'
import { t } from '../strings'
import { fieldName } from './number'
import { onListScroll, Picker } from './picker'
import { namesOf } from './pickups'
import { AREA, ROOM, STORY_FIELD, storyLabel } from './places'

export const changesOpen = signal(false)
const close = () => {
  changesOpen.value = false
}

// A field's value as loaded or as it is now (cells), in words where the number stands for something: an item, a move, a
// spell, a skill, a place or the story
const inWords = (i: number, cells: typeof values) => {
  const { group, name, slot, picker } = FIELDS[i]
  const text = cells[i].value
  const n = Number(text)
  const unknown = t('Unknown ({value})', { value: text })
  const ability = (names: typeof SKILLS, id: number) => (id ? t(names[id]?.name ?? unknown) : t('None'))
  if (i === STORY_FIELD) return storyLabel(n)
  if (i === AREA) return AREAS[n] ? t(AREAS[n]) : text
  if (i === ROOM) return t(roomName(Number(cells[AREA].value), n) ?? text)
  if (slot || (picker === 'equipped' && name.endsWith(' Book')))
    return n ? t(itemByRecord(n)?.name ?? unknown) : t('Nothing')
  if (picker === 'equipped') {
    // Which of its book's six skills. An empty slot's may be anything
    const record = Number(cells[index(group, `${name} Book`)].value)
    const book = BOOKS[record - BOOK_RECORD]
    if (!record) return t('None')
    return book && n < 6 ? ability(SKILLS, Number(cells[index('Skill Books', `${book} ${n + 1}`)].value)) : unknown
  }
  if (picker && !name.endsWith(' Level')) return ability(picker === 'skills' ? SKILLS : ABILITIES, n)
  return text
}

// The save point's name first, then the fields, and what was picked up, whose Reset puts it back
const changes = () => [
  ...(nameChanged.value
    ? [
        {
          key: -1,
          field: t('Save Point Name'),
          from: loadedName.value,
          to: name.value,
          reset: () => rename(loadedName.value),
        },
      ]
    : []),
  ...changed.value.map((i) => ({
    key: i,
    field: fieldName(i),
    from: inWords(i, loaded),
    to: inWords(i, values),
    reset: () => resetField(i),
  })),
  ...[...picked.value.keys()].map((p) => ({
    key: `${p.offset}:${p.mask}`,
    field: t('{item} ({place})', {
      item: namesOf(p).join(', '),
      place: t(PLACES.find(({ pickups }) => pickups.includes(p))?.room ?? ''),
    }),
    from: t('Missing'),
    to: t('Collected'),
    reset: () => putBack(p),
  })),
]

const List = () => {
  const list = useRef<HTMLUListElement>(null)
  // The row that was reset goes, so focus goes to the one that took its place (or Close)
  const gone = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    if (gone.current === undefined) return
    const next = list.current?.querySelectorAll('button')[gone.current]
    ;(next ?? list.current?.closest('dialog')?.querySelector<HTMLElement>('.picker-close'))?.focus()
    gone.current = undefined
  })
  return (
    <ul id="changes-list" class="picker-list" ref={list} onScroll={onListScroll}>
      {changes().map(({ key, field, from, to, reset }, row) => (
        <li class="change-entry" key={key}>
          <span class="change-value">{t('{field}: {from} -> {to}', { field, from, to })}</span>
          <button
            type="button"
            class="change-reset"
            aria-label={t('Reset {field}', { field })}
            onClick={() => {
              gone.current = row
              reset()
            }}
          >
            {t('Reset')}
          </button>
        </li>
      ))}
    </ul>
  )
}

export const ChangesWindow = () => {
  const none = !edits.value
  useEffect(() => {
    if (none) close()
  }, [none])
  return (
    <Picker id="changes" title={t('Pending changes')} open={changesOpen.value} onClose={close} closeFirst>
      {() => <List />}
    </Picker>
  )
}
