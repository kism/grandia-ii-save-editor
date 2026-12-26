// Pickups: the chests and items lying about, by place (pickups.ts), as the save was loaded. View only. Hide spoilers leaves
// out the places after the last one reached, but says how many
import { signal } from '@preact/signals'
import { hideSpoilers, save } from '../editor'
import { type Pickup, PLACES, placesReached, taken } from '../pickups'
import { language, t } from '../strings'
import { ItemIcon, onListScroll, Picker } from './picker'

const isOpen = signal(false)
const missingOnly = signal(false)

const nameOf = ({ item, gold }: Pickup) =>
  item ? t(item.name) : gold ? t('{n} Gold', { n: gold.toLocaleString(language) }) : t('Treasure Chest')

const Places = ({ view }: { view: DataView }) => {
  const reached = hideSpoilers.value ? placesReached(view) : PLACES.length
  const hidden = PLACES.length - reached
  const places = PLACES.slice(0, reached)
    .map((place) => ({ ...place, got: place.pickups.filter((p) => taken(view, p)).length }))
    .filter(({ got, pickups }) => !missingOnly.value || got < pickups.length)
  return (
    // Nothing in it takes focus, so the list does, to scroll from the keyboard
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
      {places.map(({ room, later, pickups, got }) => (
        <>
          <h3>
            <span>{later ? t('{place} (later visit)', { place: t(room) }) : t(room)}</span>
            <span>{t('{n} of {total}', { n: got, total: pickups.length })}</span>
          </h3>
          <ul>
            {pickups
              .filter((p) => !missingOnly.value || !taken(view, p))
              .map((p) => (
                <li class={taken(view, p) ? '' : 'missing'}>
                  {p.item && <ItemIcon icon={p.item.icon} />}
                  <span>{nameOf(p)}</span>
                  <small>{taken(view, p) ? t('Collected') : t('Missing')}</small>
                </li>
              ))}
          </ul>
        </>
      ))}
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
        <p>{t("Chests and items lying about, as the save has them. Gifts and shop items aren't listed.")}</p>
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
  const view = save.value
  const all = PLACES.flatMap((p) => p.pickups)
  return (
    <button
      type="button"
      class="picker-open"
      onClick={() => {
        isOpen.value = true
      }}
    >
      {t('Pickups ({n} of {total})', { n: view ? all.filter((p) => taken(view, p)).length : 0, total: all.length })}
    </button>
  )
}
