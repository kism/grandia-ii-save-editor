// Top right, Saves: the saves shipped with the site (scripts/bundled-saves.ts), what each holds read at build time. A row
// opens its save as if dropped, so unsaved edits ask first; or, from the VMU window, goes in place of a save there

import bundledSaves from 'virtual:bundled-saves'
import { signal } from '@preact/signals'
import { original } from '../editor'
import { bundledFile, open, replaceSave } from '../files'
import { SaveCells } from '../saves-list'
import { t } from '../strings'
import { Picker, SearchList } from './picker'

// into: the save on a VMU to replace, or the slot to fill (empty)
export const savesOpen = signal<{ into?: string; empty?: boolean }>()
const close = () => {
  savesOpen.value = undefined
}

// More info (remembered) shows the second line of each row (saves-list.tsx)
const more = signal(localStorage.getItem('saves-more') === '1')

const Rows = ({ into, empty }: { into?: string; empty?: boolean }) => (
  <>
    <p>{t("From the editor's author's own playthrough of the PC version, earliest first.")}</p>
    {into && (
      <p id="saves-replacing">
        {empty
          ? t('Pick the save to put in {save}', { save: into })
          : t('Pick the save to put in place of {save}', { save: into })}
      </p>
    )}
    <SearchList
      id="saves"
      placeholder={t('Search saves')}
      tools={
        <label class="option">
          <input
            type="checkbox"
            id="saves-more"
            checked={more.value}
            onChange={(e) => {
              more.value = e.currentTarget.checked
              localStorage.setItem('saves-more', more.value ? '1' : '0')
            }}
          />{' '}
          <span>{t('More info')}</span>
        </label>
      }
      between={
        <div class="saves-row saves-head" aria-hidden="true">
          <span>{t('Save point')}</span>
          <span>{t('Play Time')}</span>
          <span>{t('Level')}</span>
        </div>
      }
    >
      {bundledSaves.map((save) => (
        <button
          type="button"
          class="saves-row"
          aria-current={save.name === original.value?.name ? 'true' : undefined}
          onClick={async () => {
            close()
            const file = await bundledFile(save)
            if (into) replaceSave(into, file)
            else open(file)
          }}
        >
          <SaveCells save={save} />
        </button>
      ))}
    </SearchList>
    <p>
      <a href="/saves">{t('All of these to download, by area')}</a>
    </p>
  </>
)

export const SavesWindow = () => (
  <Picker
    id="saves"
    title={t('Example saves')}
    class={more.value ? 'more' : ''}
    open={!!savesOpen.value}
    onClose={close}
  >
    {() => <Rows {...savesOpen.value} />}
  </Picker>
)
