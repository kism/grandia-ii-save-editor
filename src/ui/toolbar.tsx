// The bar that stays at the top of the screen while scrolling: Download, Reset all, Changes, VMU, Issues and, on narrow
// screens, Jump to
import { useSignal } from '@preact/signals'
import { useLayoutEffect } from 'preact/hooks'
import { changed, invalid, nameChanged, original, pending, reset, windowShows } from '../editor'
import { cardOpen, isDreamcast, narrow } from '../files'
import { t } from '../strings'
import { changesOpen } from './changes'
import { fieldName } from './number'

// Lit while there are edits: a span a letter, each a step along the rainbow it cycles (style.css), in its own text, as
// redrawing bitmapText.ts's canvas each frame is too slow
const Download = () => {
  const text = original.value?.local
    ? t('Save to the SAVES folder')
    : narrow.value
      ? t('Download')
      : t('Download edited save')
  return (
    <button
      type="submit"
      id="download"
      class={pending.value ? 'changed' : ''}
      data-own-text={pending.value ? '' : undefined}
    >
      {[...text].map((c, i) => (
        <span style={{ '--i': String(i) }}>{c}</span>
      ))}
    </button>
  )
}

// Every box the browser would block the download over, each a button to go to it: the browser's own bubble shows only the
// first, maybe off screen. Asked of the page, whose words for what's wrong are the browser's, once it's drawn
const useIssues = () => {
  const boxes = useSignal<HTMLInputElement[]>([])
  const what = invalid.value
  // Once every box has been redrawn, but before the screen is, so the bar doesn't jump a moment later
  useLayoutEffect(() => {
    queueMicrotask(() => {
      boxes.value = [...document.querySelectorAll<HTMLInputElement>('#editor input:invalid')].filter(
        (input) => input.willValidate,
      )
    })
  }, [what])
  return boxes.value
}

const Issues = () => {
  const boxes = useIssues()
  const open = useSignal(false)
  if (!boxes.length) open.value = false
  return (
    <>
      <button
        type="button"
        id="issues"
        aria-controls="issues-list"
        aria-expanded={open.value}
        hidden={!boxes.length}
        onClick={() => {
          open.value = !open.value
        }}
      >
        {t('Issues ({n})', { n: boxes.length })}
      </button>
      <ul id="issues-list" hidden={!open.value}>
        {open.value &&
          boxes.map((box) => (
            <li key={box.id}>
              <button
                type="button"
                class="issue-entry"
                onClick={() => {
                  open.value = false
                  box.closest('label')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                  box.focus({ preventScroll: true })
                }}
              >
                {t('{field}: {problem}', {
                  field: box.id === 'name' ? t('Save Point Name') : fieldName(Number(box.id.slice('field-'.length))),
                  problem: box.validationMessage,
                })}
              </button>
            </li>
          ))}
      </ul>
    </>
  )
}

// Narrow screens only (style.css): only the windows showing, as iOS lists hidden options too (a spoiler)
const Jump = ({ groups }: { groups: string[] }) => (
  <select
    id="jump"
    aria-label={t('Jump to')}
    value=""
    onChange={(e) => {
      const select = e.currentTarget
      const top = document.querySelector(`fieldset[data-group="${select.value}"]`)?.getBoundingClientRect().top ?? 0
      const bar = select.closest('.toolbar')?.getBoundingClientRect().height ?? 0
      select.value = ''
      // Clear of the bar, which sticks 6px down, and both frames' 6px overhang
      scrollTo({ top: scrollY + top - bar - 24 })
    }}
  >
    <option value="">{t('Jump to')}</option>
    {groups.filter(windowShows).map((group) => (
      <option key={group} value={group}>
        {t(group)}
      </option>
    ))}
  </select>
)

export const Toolbar = ({ groups }: { groups: string[] }) => {
  const edits = changed.value.length + (nameChanged.value ? 1 : 0)
  return (
    <div class="toolbar" data-covers-text>
      <Download />
      <button
        type="button"
        id="reset"
        title={t('Put every field back as the save had it')}
        disabled={!edits}
        onClick={() => reset()}
      >
        {t('Reset all')}
      </button>
      <button
        type="button"
        id="changes"
        aria-haspopup="dialog"
        hidden={!edits}
        onClick={() => {
          changesOpen.value = true
        }}
      >
        {t('Changes ({n})', { n: edits })}
      </button>
      <button
        type="button"
        id="card"
        aria-haspopup="dialog"
        title={t('Edit another save on this VMU, or replace one with an example save or a file')}
        hidden={!isDreamcast()}
        onClick={() => {
          cardOpen.value = true
        }}
      >
        {t('VMU')}
      </button>
      <Issues />
      <Jump groups={groups} />
    </div>
  )
}
