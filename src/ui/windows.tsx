// Every window that opens over the page. Saves comes after VMU, as it opens over it
import { CardWindow } from './card'
import { ChangesWindow } from './changes'
import { EquipmentWindow } from './equipment'
import { Menus } from './menus'
import { PickupsWindow } from './pickups'
import { LocationWindow, StoryMoveWindow, StoryWindow, ViewWindow } from './places'
import { SavesWindow } from './saves'
import { SlotsWindow } from './slots'

export const Windows = () => (
  <>
    <Menus />
    <EquipmentWindow />
    <SlotsWindow />
    <PickupsWindow />
    <LocationWindow />
    <ViewWindow />
    <StoryWindow />
    <StoryMoveWindow />
    <ChangesWindow />
    <CardWindow />
    <SavesWindow />
  </>
)
