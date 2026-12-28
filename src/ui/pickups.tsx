// Pickups: the chests and items lying about, by place (pickups.ts), and picking up what's missing (editor.ts pickUp). What
// the save was loaded with stays. Hide spoilers leaves out the places after the last one reached, but says how many
import { signal } from '@preact/signals'
import { collected, hideSpoilers, picked, pickUp, putBack, save } from '../editor'
import { type Pickup, PLACES, placesReached, taken } from '../pickups'
import { itemByRecord } from '../save'
import { language, t } from '../strings'
import { ItemIcon, onListScroll, Picker } from './picker'

const isOpen = signal(false)
const missingOnly = signal(false)

const itemsOf = (p: Pickup) => p.items.flatMap((record) => itemByRecord(record) ?? [])
const goldOf = ({ gold }: Pickup) => (gold ? [t('{n} Gold', { n: gold.toLocaleString(language) })] : [])
export const namesOf = (p: Pickup) => [...itemsOf(p).map((item) => t(item.name)), ...goldOf(p)]

// A chest's three items share its checkbox
const Row = ({ view, p }: { view: DataView; p: Pickup }) => (
  <li class={picked.value.has(p) ? 'changed' : collected(p) ? '' : 'missing'}>
    <label>
      <span>
        {itemsOf(p).map((item) => (
          <span>
            <ItemIcon icon={item.icon} />
            {t(item.name)}
          </span>
        ))}
        {goldOf(p)}
      </span>
      <input
        type="checkbox"
        aria-label={namesOf(p).join(', ')}
        disabled={taken(view, p)}
        checked={collected(p)}
        onChange={(e) => (e.currentTarget.checked ? pickUp([p]) : putBack(p))}
      />
    </label>
  </li>
)

const Places = ({ view }: { view: DataView }) => {
  const reached = hideSpoilers.value ? placesReached(view) : PLACES.length
  const hidden = PLACES.length - reached
  // Missing only goes by the save as loaded, so a row doesn't vanish as it's ticked
  const places = PLACES.slice(0, reached)
    .map((place) => ({ ...place, shown: place.pickups.filter((p) => !missingOnly.value || !taken(view, p)) }))
    .filter(({ shown }) => shown.length)
  return (
    // Where all is collected nothing in it takes focus, so the list does, to scroll from the keyboard
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for a form's controls
    <div
      id="pickups-list"
      class="picker-list"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls
      tabIndex={0}
      role="group"
      aria-label={t('Pickups')}
      onScroll={onListScroll}
    >
      {places.map(({ room, later, pickups, shown }) => {
        const name = later ? t('{place} (later visit)', { place: t(room) }) : t(room)
        const got = pickups.filter(collected).length
        return (
          <>
            <div class="pickups-place">
              <h3>
                <span>{name}</span>
                <span>{t('{n} of {total}', { n: got, total: pickups.length })}</span>
              </h3>
              {got < pickups.length && (
                <button
                  type="button"
                  class="change-reset"
                  aria-label={t('Pick up all: {place}', { place: name })}
                  onClick={(e) => {
                    // The button goes, so its focus goes to the list
                    e.currentTarget.closest<HTMLElement>('.picker-list')?.focus({ preventScroll: true })
                    pickUp(pickups)
                  }}
                >
                  {t('Pick up all')}
                </button>
              )}
            </div>
            <ul>
              {shown.map((p) => (
                <Row view={view} p={p} />
              ))}
            </ul>
          </>
        )
      })}
      {!places.length && <p>{t('Nothing missing')}</p>}
      {hidden > 0 && <p>{t('Places not reached yet, hidden as spoilers: {n}', { n: hidden })}</p>}
    </div>
  )
}

export const PickupsWindow = () => (
  <Picker
    id="pickups"
    title={t('Pickups')}
    open={isOpen.value}
    onClose={() => {
      isOpen.value = false
    }}
  >
    {() => (
      <>
        <p>
          {t(
            "Chests and items lying about. Ticking one picks it up: it's added to your items or gold. Gifts and shop items aren't listed.",
          )}
        </p>
        <label class="option">
          <input
            type="checkbox"
            id="pickups-missing"
            checked={missingOnly.value}
            onChange={(e) => {
              missingOnly.value = e.currentTarget.checked
            }}
          />{' '}
          <span>{t('Missing only')}</span>
        </label>
        {save.value && <Places view={save.value} />}
      </>
    )}
  </Picker>
)

// Metadata's button
export const PickupsButton = () => {
  const all = PLACES.flatMap((p) => p.pickups)
  return (
    <button
      type="button"
      class="picker-open"
      onClick={() => {
        isOpen.value = true
      }}
    >
      {t('Pickups ({n} of {total})', { n: all.filter(collected).length, total: all.length })}
    </button>
  )
}
