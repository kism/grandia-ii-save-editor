// Search locations and Search story, under "Allow dangerous edits": the rooms the disc has a map for, and the points the
// scripts set
import { signal } from '@preact/signals'
import { edit, index, moveTo, num, save } from '../editor'
import { AREAS, hex, ROOMS, roomExists, roomName, roomPosition, STORY, storyPoint } from '../save'
import { language, t } from '../strings'
import { Markup, Picker, SearchList } from './picker'

export const AREA = index('Location', 'Area')
export const ROOM = index('Location', 'Room')
export const STORY_FIELD = index('Location', 'Story')

// A room's name, with its area's when the name doesn't already say it ("CARBO INN, Carbo Village")
export const placeName = (a: number, r: number) => {
  const room = roomName(a, r)
  const name = room && t(room)
  const area = AREAS[a] && t(AREAS[a])
  if (!name) return area ? t('{area}, unnamed room', { area }) : t('Unnamed room')
  return area && !name.toLowerCase().includes(area.toLowerCase()) ? t('{room}, {area}', { room: name, area }) : name
}

// "Elena joined the party at CARBO VILLAGE (3200)": the last story point reached, the guide's words where it has them
// With allRooms, every room that sets it ("at X or Y"), for the Search story rows; else only the first, which is where the
// player was
export const storyLabel = (at: number, allRooms = false) => {
  const point = storyPoint(at)
  const rooms = point?.rooms.slice(0, allRooms ? undefined : 1) ?? []
  const where = rooms.length ? rooms.map((r) => placeName(...r)).join(t(' or ')) : t('no room')
  const event = point?.event ?? t('A scene')
  const text = !point
    ? t('Before the story')
    : point.exact
      ? t('{event} at {where}', { event, where })
      : t('After: {event} at {where}', { event, where })
  return t('{text} ({hex})', { text, hex: at.toString(16).toUpperCase().padStart(4, '0') })
}

export const locationOpen = signal(false)
const closeLocation = () => {
  locationOpen.value = false
}
// Many rooms share a name, so each row also has its area and the numbers as in the boxes, then in hex. A room with a
// position to put the player at shows its kind's icon; the kind is still searchable and read out
const Room = ({ area, room }: { area: number; room: number }) => {
  const text = `${placeName(area, room)} (${area}:${room}, ${hex(area)}:${hex(room)})`
  const kind = roomPosition(area, room)?.kind
  return (
    <button
      type="button"
      class={kind?.replace(' ', '-')}
      aria-label={kind && t('{room}, {kind}', { room: text, kind: t(kind) })}
      aria-current={area === num(AREA) && room === num(ROOM) ? 'true' : undefined}
      onClick={() => {
        moveTo(area, room)
        closeLocation()
      }}
    >
      {text}
    </button>
  )
}
export const LocationWindow = () => (
  <Picker id="location" label={t('Search locations')} open={locationOpen.value} onClose={closeLocation}>
    {() => (
      <SearchList
        id="location"
        placeholder={t('Search by name, area or number')}
        between={
          <Markup
            class="location-hint"
            html={t(
              'Picking a room puts you on its <span class="position-icon save-point" aria-hidden="true"></span> save point, or else at its <span class="position-icon entrance" aria-hidden="true"></span> entrance. Rooms without either (world map, story scenes) keep your spot. Numbers are area:room.',
            )}
          />
        }
      >
        {ROOMS.map(({ area, room }) => (
          <Room area={area} room={room} />
        ))}
      </SearchList>
    )}
  </Picker>
)

// View location: the room in 3D, where the player is in it, and its items, those collected (as loaded) struck through. It's
// the /maps page in a frame, which reads these off it (viewer.ts host): nothing of the save goes in an address
export const viewOpen = signal(false)
const FLAGS = 0x1004
export const ViewWindow = () => (
  <Picker
    id="location-view"
    title={t('View location')}
    open={viewOpen.value}
    onClose={() => {
      viewOpen.value = false
    }}
  >
    {() => {
      const room = [AREA, ROOM]
        .map((i) => num(i).toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase()
      const view = save.value
      return (
        <>
          <p>{t('Items already collected are struck through.')}</p>
          {/* biome-ignore lint/a11y/useIframeTitle: named by aria-label, as a title would show as a tooltip */}
          <iframe
            src={`/maps?lang=${language}#${room}`}
            aria-label={t('The room in 3D')}
            data-room={room}
            data-at={['X', 'Y', 'Z'].map((name) => num(index('Location', name))).join()}
            data-collected={view && Array.from({ length: 64 }, (_, i) => view.getUint8(FLAGS + i)).join()}
          />
        </>
      )
    }}
  </Picker>
)
export const ViewButton = () => (
  <button
    type="button"
    id="location-view"
    class="picker-open"
    disabled={!roomExists(num(AREA), num(ROOM))}
    onClick={() => {
      viewOpen.value = true
    }}
  >
    {t('View location')}
  </button>
)

// Any point the scripts set, in order.
// ponytail: a loaded value that isn't one of them has no row; Reset all brings it back
export const storyOpen = signal(false)
const closeStory = () => {
  storyOpen.value = false
}
export const StoryWindow = () => (
  <Picker id="story" label={t('Search story')} open={storyOpen.value} onClose={closeStory}>
    {() => (
      <SearchList id="story" placeholder={t('Search by event, place or number')}>
        {STORY.map(({ at }) => (
          <button
            type="button"
            aria-current={at === num(STORY_FIELD) ? 'true' : undefined}
            onClick={() => {
              edit(STORY_FIELD, String(at))
              closeStory()
              // Not when the save is in a room that sets it already
              const rooms = storyPoint(at)?.rooms ?? []
              moveOpen.value = rooms.length > 0 && !rooms.some(([a, r]) => a === num(AREA) && r === num(ROOM))
            }}
          >
            {storyLabel(at, true)}
          </button>
        ))}
      </SearchList>
    )}
  </Picker>
)

// After picking a story point, a popup offers to move to a room that sets it: the one room/story pairing the game is known
// to produce
const moveOpen = signal(false)
const closeMove = () => {
  moveOpen.value = false
}
export const StoryMoveWindow = () => (
  <Picker id="story-move" title={t('Move there too?')} close={t('Stay here')} open={moveOpen.value} onClose={closeMove}>
    {() => (
      <>
        <p>
          {t(
            'The game sets this story point in the rooms below, so the save is most likely to work in one of them. A guess at the spot: its save point, else its entrance.',
          )}
        </p>
        <div id="story-rooms" class="button-row">
          {storyPoint(num(STORY_FIELD))?.rooms.map(([a, r]) => (
            <button
              type="button"
              onClick={() => {
                moveTo(a, r)
                closeMove()
              }}
            >
              {t('Go to {place}', { place: placeName(a, r) })}
            </button>
          ))}
        </div>
      </>
    )}
  </Picker>
)
