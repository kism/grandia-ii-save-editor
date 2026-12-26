// The page under the drop area: the status line, then the form once a save is open
import { useLayoutEffect, useRef } from 'preact/hooks'
import { original, save, unusualSigns } from '../editor'
import { cardOpen, status } from '../files'
import { t } from '../strings'
import { Form } from './form'
import { LocalSaves } from './local-saves'

// Signs that the save as loaded was edited (unusual.ts). Only a note, closed again for each save. Its own text, as the
// canvas would draw the list while it's closed (bitmapText.ts)
const Unusual = () => {
  const details = useRef<HTMLDetailsElement>(null)
  const view = save.value
  useLayoutEffect(() => {
    if (details.current) details.current.open = false
  }, [view])
  const signs = unusualSigns.value
  return (
    <details id="unusual" data-own-text ref={details} hidden={!signs.length}>
      <summary>{t('This save looks edited ({n})', { n: signs.length })}</summary>
      <p>{t("Normal play is very unlikely to give what's listed here. The save opens and downloads as usual.")}</p>
      <ul id="unusual-list">
        {signs.map(({ text }) => (
          <li>{text}</li>
        ))}
      </ul>
    </details>
  )
}

export const App = () => (
  <>
    {import.meta.env.DEV && <LocalSaves />}
    <p id="status" role="status">
      {status.value}
    </p>
    <Unusual />
    {/* A VMU image waits for a save to be picked: this brings its VMU window back */}
    {!save.value && original.value?.picking && (
      <button
        type="button"
        id="card-pick"
        aria-haspopup="dialog"
        onClick={() => {
          cardOpen.value = true
        }}
      >
        {t('Pick a save')}
      </button>
    )}
    {save.value && <Form />}
  </>
)
