// A Dreamcast save's VMU window (toolbar VMU): the game's 10 slots on its VMU image, or the one .VMS or .dci, each to edit,
// download, or replace (an empty one, fill) with an example save (the Saves window, picking for it) or a file (files.ts
// replaceSave). It stays open, showing what the slot holds now

import bundledSaves from 'virtual:bundled-saves'
import { useSignal } from '@preact/signals'
import { useRef } from 'preact/hooks'
import { type Original, original } from '../editor'
import { openFile, SLOTS } from '../file'
import { cardOpen, download, open, replaceSave } from '../files'
import { load, readName } from '../save'
import { t } from '../strings'
import { extract } from '../vmu'
import { onListScroll, Picker } from './picker'
import { savesOpen } from './saves'

const close = () => {
  cardOpen.value = false
}

const Action = (props: { text: string; label: string; onClick: () => void; controls?: string; expanded?: boolean }) => (
  <button
    type="button"
    class="change-reset"
    aria-label={props.label}
    aria-controls={props.controls}
    aria-expanded={props.expanded}
    onClick={props.onClick}
  >
    {props.text}
  </button>
)

const Slots = ({ card, local, name: fileName, vms, picking }: Original) => {
  // What can go into a slot, behind its Replace (Set when empty): on a line of its own under it after the game's hand
  // pointing up (style.css .card-into), one slot's at a time
  const showing = useSignal<string>()
  const fileFor = useRef<string | undefined>(undefined)
  const file = useRef<HTMLInputElement>(null)
  // A card's saves and empty slots in slot order
  const rows = card ? [...card.saves, ...card.empty].sort() : [fileName]
  return (
    <>
      <ul id="card-list" class="picker-list" onScroll={onListScroll}>
        {rows.map((save) => {
          const empty = !!card?.empty.includes(save)
          const current = !card || (!picking && save === card.name)
          // As the game's save menu numbers it, and its save point name as its load menu shows it
          const slot = SLOTS.indexOf(save)
          const label = slot < 0 ? save : t('Slot {n} ({save})', { n: slot + 1, save })
          let point = ''
          try {
            if (!empty) point = readName(load(card ? openFile(card.raw, save).vms : vms))
          } catch {}
          const into = `card-into-${save}`
          return (
            <li class="change-entry" key={save}>
              <span class="change-value">
                {empty
                  ? t('{save}: empty', { save: label })
                  : point
                    ? t('{save}: {point}', { save: label, point })
                    : label}
              </span>
              {/* The open save says so where the others have Edit (style.css .card-open lines it up with the buttons) */}
              {current ? (
                <span class="card-open">{t('(open)')}</span>
              ) : (
                card &&
                !empty && (
                  <Action
                    text={t('Edit')}
                    label={t('Edit {save}', { save })}
                    onClick={() => {
                      close()
                      open(new File([card.raw], fileName), { local, pick: save, replaced: original.value?.replaced })
                    }}
                  />
                )
              )}
              {/* The card's copy, as a .VMS: what this editor opens, and what this window can put back in a slot.
                  ponytail: the open save's edits aren't in it; the toolbar's Download has them */}
              {card && !empty && (
                <Action
                  text={t('Download')}
                  label={t('Download {save}', { save })}
                  onClick={() => download(new Uint8Array(extract(card.raw, save)), `${save}.VMS`)}
                />
              )}
              <Action
                text={empty ? t('Set') : t('Replace')}
                label={empty ? t('Set {save}', { save }) : t('Replace {save}', { save })}
                controls={into}
                expanded={showing.value === save}
                onClick={() => {
                  showing.value = showing.value === save ? undefined : save
                }}
              />
              <span class="card-into" id={into} hidden={showing.value !== save}>
                <i aria-hidden="true" />
                {bundledSaves.length > 0 && (
                  <Action
                    text={t('Example save')}
                    label={
                      empty
                        ? t('Put an example save in {save}', { save })
                        : t('Replace {save} with an example save', { save })
                    }
                    // Its window opens over this one
                    onClick={() => {
                      savesOpen.value = { into: save, empty }
                    }}
                  />
                )}
                <Action
                  text={t('File')}
                  label={empty ? t('Put a file in {save}', { save }) : t('Replace {save} with a file', { save })}
                  onClick={() => {
                    fileFor.current = save
                    file.current?.click()
                  }}
                />
              </span>
            </li>
          )
        })}
      </ul>
      <input
        type="file"
        id="card-file"
        ref={file}
        hidden
        onChange={async (e) => {
          const input = e.currentTarget
          const [source] = input.files ?? []
          if (source && fileFor.current) {
            await replaceSave(fileFor.current, source)
            showing.value = undefined
          }
          // So picking the same file again counts as a change
          input.value = ''
        }}
      />
    </>
  )
}

export const CardWindow = () => (
  <Picker id="card" title={t('Dreamcast saves')} open={cardOpen.value} onClose={close}>
    {() => (
      <>
        <p>
          {t(
            "A replacement keeps the slot's icon and takes the other save's game data, PC saves too. An empty slot gets a new save. Download to keep it.",
          )}
        </p>
        {original.value && <Slots {...original.value} />}
      </>
    )}
  </Picker>
)
