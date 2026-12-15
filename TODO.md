# TODO

## Kieran

- Make local mode which looks at your saves in retroarch or steam

## Check in the game

- [ ] Edited saves load on a real Dreamcast or an emulator (the README TODO), not only the PC version.
- [ ] Play Time rate: the editor assumes 60 frames a second; Cofeiini's guide says 30. `saves/GRANDIA2_012.VMS` reads
  16:27 at 60 or 32:55 at 30: compare with slot 12 on the PC load screen, then fix `formatFrames` and its test.
- [ ] Max HP vs HP: the guide calls +0x1C "Max HP" and +0x1E "HP", but saves hold HP above Max HP (Ryudo 4219 / 3704
  in `GRANDIA2_012.VMS`, and MP too: Elena 351 / 301), while SP looks right (120 / 259). Either the guide swapped the
  HP and MP labels, or +0x1C is the max before equipment. Check against the in-game status screen and fix the names
  and order (`save.ts` `character`).
- [x] Golden Potion and Indigo Potion: the game's item table settles it (0xB41 Indigo, 0xB4B Golden).
- [ ] King Roan: the guide has no story point for his return, so his window replaces Roan's from Roan's goodbye
  (0x62D4). Note the story progress (big-endian u16 at 0xEBC) of a save just after King Roan rejoins and use it in
  `save.ts` `JOINS`. Also: whether Tio or Mareg leave for good at some point, so they could hide again.
- [ ] PC saves: the header keeps its own copies of the save point name at 0x12 and 0x70, which `writeName` leaves
  alone. Rename a save point, and if the PC load menu still shows the old name, rewrite those too (`save.ts`).

## Fields from Cofeiini's guide (Steam, "Dissecting Grandia 2 save data for editing", in `dump/othersteam.txt`)

- [x] Per-character stats, level and skill slots (with the game's caps unless "Allow dangerous edits").
- [x] Hard Mode as a checkbox.
- [x] Every item, the ones past the hand-picked set behind "Show every item".
- [x] Special moves and Mana Egg magic by name, with levels (names from XLS_DATA entry 4).
- [x] Skill books by name (XLS_DATA entry 6) and each character's six equipped skills.
- [ ] Equipped skills: only the first "Skill Slots" are usable in game; the picker offers all six. And whether the
  game allows the same skill twice (Ryudo's PC save has Strength from two books).
- [x] Ability slots are fixed by the game (XLS_DATA entries 2, 3, 5 = a new game's eggs, moves, books); only levels
  change, so with game limits only levels are editable. A slot's third byte is the unlock requirement ("BookLvl" 15
  for each book's last skill in `dump/gamefaqs/10151.txt`; 6-50 for egg spells), the fourth game data too.
- [ ] Unlock rule: is a book's last skill (BookLvl 15) learnable once the book's other skill levels add up to 15? The
  PC save fits that; with game limits, a level above 0 there could be checked.

- [x] Save point names per room: scraped from the PC version's uncompressed map scripts (`src/room-names.json`).
- [x] Location: moving to a room puts the player on its save point (`src/save-points.json`, 52 rooms).
- [x] Location: rooms without a save point use their first door's entrance (`src/entrances.json`, map script header
  slot 1). 223 of 255 rooms have a position; the world map and story scenes keep the old one.
- [ ] Location: try entrance positions in game. Unknown: whether loading at a door spot triggers the exit or a
  cutscene. The facing angle (entrance record +16) has no known save field; camera mode and rotation (0x2EC, 0x2F0)
  may need setting too.

- [ ] Chest tracker: the guide's "Collected Items" sections list 375 pickups (chests and items lying about) as bits
  from 0x1004, each named with its room ("Treasure Chest (Witt Forest Path)", 0x1004 bit 5). Show per area what the
  save has collected and what's still out there (a checklist for completionists, and a way to re-open a missed or
  one-time chest). Parse the guide into JSON once (third-party data: credit it), or better, find the flags in the
  map scripts (slot 19 placed objects next to the save point's kind 6?) to get every chest with its room and contents.
  Bit order: check whether the guide's "bit 1" is the low bit against a save before and after opening one chest.

- [x] Story progress named (read only): one u16 counter, 388 points set by the map scripts (`src/story.json`).
- [x] Story progress picker: only those 388 points, under "Allow dangerous edits" with the location.
- [ ] Story progress in game: going back a little to replay a scene is probably fine; skipping ahead misses what the
  scenes give (party members at 0xFB4, items, boss flags), which is how the guide's soft-locks happen. Try both, and
  word the warning from what happens. Spoiler protection still follows the story as loaded, not as edited.
- [ ] Spoiler joins from the scripts: `JOINS` comes from the guide; the scripts that set each join point could
  confirm it, and find when King Roan rejoins (see "Check in the game" above).
- [ ] Describe the other 244 story points: the text the script shows around each `09 08 00` write might name it.

Left out on purpose: plot events (edited), party members and boss flags (the guide says they soft-lock or crash), the name at
+0x00 (unused).

## UX ideas (from the UX audit)

- [ ] Masonry layout: windows no longer stretch, but a grid row is still as tall as its tallest window, so the page
  stays long (about 5,800px with a late save). CSS columns would pack them but flow top to bottom (characters down
  one column); wait for `grid-lanes`/masonry, or order the windows by hand.
- [ ] "Max" buttons: all items to 99, a character to level 99, every egg spell and book skill to Lv 5 (within game
  limits unless "Allow dangerous edits").
- [ ] A problems list by Download: the browser shows one bubble for the first invalid field, which may be off screen.
  List them all ("Ryudo Exp, Holy Egg count") as links.
- [ ] Merge windows: a Magic / Skills button on each egg and book row instead of the separate Mana Egg Magic and
  Skill Books windows.
- [ ] Equipment, Moves and Skills on one row in each character window, not three stacked full-width buttons.
- [ ] Section headings or jump links (Characters, Items, Abilities).
- [ ] Tooltips carry real information (options, item descriptions) but don't show on touch screens: a visible note
  under the options, and item descriptions on tap.
- [ ] Empty state: where saves live (RetroArch, Steam, a VMU dump) and that the file never leaves the browser.
- [ ] Download keeps the original file name, so it's easy to overwrite the only copy: say "keep your original" by it.
- [ ] Per-row reset (Reset all exists).
- [ ] 320px wide screens still overflow by about 38px (360 and up fit).

## Known shortcuts (`ponytail:` comments)

- [ ] VMU images: the first Grandia save on the card is edited; add a picker if people keep several (`file.ts`).
- [ ] `?css=boring` paints the game theme for a moment first (`main.ts`).
