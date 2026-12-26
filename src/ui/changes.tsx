// Changes (n): each edited field as loaded -> now, with its own Reset
import { signal } from '@preact/signals'
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks'
import { changed, loaded, loadedName, name, nameChanged, rename, resetField, values } from '../editor'
import { t } from '../strings'
import { fieldName } from './number'
import { onListScroll, Picker } from './picker'

export const changesOpen = signal(false)
const close = () => {
  changesOpen.value = false
}

// The save point's name first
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
    from: loaded[i].value,
    to: values[i].value,
    reset: () => resetField(i),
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
  const none = !changed.value.length && !nameChanged.value
  useEffect(() => {
    if (none) close()
  }, [none])
  return (
    <Picker id="changes" title={t('Pending changes')} open={changesOpen.value} onClose={close} closeFirst>
      {() => <List />}
    </Picker>
  )
}
