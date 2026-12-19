# TODO

## Kieran

- Screenshots in repo for comparison, get bit-perfect screenshots from retroarch
- ~~HP, MP, SP, Coins using in-game graphics~~
  - Compare with screenshots

## Check in the game

- [ ] Edited saves load on a real Dreamcast or an emulator (the README TODO), not only the PC version.
- [x] Play Time rate: 30 frames a second, as Cofeiini's guide says (a PC save shown as 18:52:05 holds 2037750).
- [x] Max HP vs HP: the labels are right; Max HP (+0x1C) is the max before skills. The game adds equipped skills on
      load (Garlan Inn PC save: Ryudo 2098 / 1298 with Life Up 5 shows 2098/2098; Elena 2015 / 1263 shows 2015/2063). Max
      sets both to 9999 and the game shows 9999/9999 even with Life Up, so it caps there.
- [x] Golden Potion and Indigo Potion: the game's item table settles it (0xB41 Indigo, 0xB4B Golden).
- [ ] Party in the Saves window: its More info heads follow `metCharacters` (the guide's join points), so early saves
      show Ryudo alone while Elena travels with him. Use the save's own party once 0xFB4 is understood: in this
      playthrough its 0x40 bit came and went with Elena following, and dropped while she fought in Garmia Tower.
- [x] King Roan: rejoins at 0x8DCC ("Fought Valmar Young", Cyrum Kingdom after Valmar's Moon, per the GameFAQs
      walkthroughs in `dump/gamefaqs/`); neither Roan shows from his goodbye (0x62D4) until then.
- [ ] Mareg dies before that return (GameFAQs walkthroughs), so he could hide again: find the story point.
- [x] PC saves: the load menu shows a renamed save point, so it reads the name from the data, not the header's copies
      at 0x12 and 0x70 (which `writeName` leaves alone).

## Fields from Cofeiini's guide (Steam, "Dissecting Grandia 2 save data for editing", in `dump/othersteam.txt`)

- [x] Per-character stats, level and skill slots (with the game's caps unless "Allow dangerous edits").
- [x] Hard Mode as a checkbox.
- [x] Every item, the ones past the hand-picked set behind "Show every item".
- [x] Special moves and Mana Egg magic by name, with levels (names from XLS_DATA entry 4).
- [x] Skill books by name (XLS_DATA entry 6) and each character's six equipped skills.
- [x] Equipped skills past "Skill Slots": the game neither shows nor uses them but keeps them when saving (Ryudo, 2
      slots, Intelligence in slot 5). With game limits the picker offers only the first Skill Slots (plus a filled later one, to empty).
- [x] Equipped skills twice: the same skill can be equipped from different books, but each book's skill goes to one
      slot of one character. With game rules the Skills picker disables one held elsewhere and says whose it is.
- [x] Ability slots are fixed by the game (XLS_DATA entries 2, 3, 5 = a new game's eggs, moves, books); only levels
      change, so with game limits only levels are editable. A slot's third byte is the unlock requirement ("BookLvl" 15
      for each book's last skill in `dump/gamefaqs/10151.txt`; 6-50 for egg spells), the fourth game data too.
- [ ] Unlock rule: is a book's last skill (BookLvl 15) learnable once the book's other skill levels add up to 15? The
      PC save fits that; with game limits, a level above 0 there could be checked.

- [x] Save point names per room: scraped from the PC version's uncompressed map scripts (`src/room-names.json`).
- [x] Location: moving to a room puts the player on its save point (`src/save-points.json`, 52 rooms).
- [x] Location: rooms without a save point use their first door's entrance (`src/entrances.json`, map script header
      slot 1). 223 of 255 rooms have a position; the world map and story scenes keep the old one.
- [x] Location: entrance positions load fine in the PC version (a few rooms tried): no exit or cutscene fires, and
      the facing angle and camera (0x2EC, 0x2F0) didn't need setting. A room whose story trigger sits on its door could
      still fire one.

- [ ] Chest tracker: the guide's "Collected Items" sections list 375 pickups (chests and items lying about) as bits
      from 0x1004, each named with its room ("Treasure Chest (Witt Forest Path)", 0x1004 bit 5). Show per area what the
      save has collected and what's still out there (a checklist for completionists, and a way to re-open a missed or
      one-time chest). Parse the guide into JSON once (third-party data: credit it), or better, find the flags in the
      map scripts (slot 19 placed objects next to the save point's kind 6?) to get every chest with its room and contents.
      Bit order: the guide's "bit 1" is the high bit (0x80), checked on Witt Forest Path. Parsed into `src/flags.json`
      (with the guide's 15 optional boss flags); `scripts/diff-saves.ts` names them. Still to do: the editor window.

- [x] Story progress named (read only): one u16 counter, 388 points set by the map scripts (`src/story.json`).
- [x] Story progress picker: only those 388 points, under "Allow dangerous edits" with the location.
- [ ] Story progress in game: going back a little to replay a scene is probably fine; skipping ahead misses what the
      scenes give (party members at 0xFB4, items, boss flags), which is how the guide's soft-locks happen. Try both, and
      word the warning from what happens. Spoiler protection still follows the story as loaded, not as edited.
      Found so far: skill books and Mana Eggs can be maxed at any point with enough coins, but special moves open for
      upgrading as the story goes, and skipping ahead doesn't open them: probably boss flags, not the story counter. Find
      which flags (diff saves from just before and after a boss).
- [ ] Spoiler joins from the scripts: `JOINS` comes from the guide; the scripts that set each join point could
      confirm it, and find when King Roan rejoins (see "Check in the game" above).
- [ ] Describe the other 244 story points: the text the script shows around each `09 08 00` write might name it.
- [x] Story and room together: picking a story point offers its rooms in a popup (save point, else entrance).
- [ ] Which story points each room is fine at: the map scripts test progress as ranges, so `extract-assets.py` could
      record the ranges each room checks and the location search could mark rooms that react to the current story. Needs
      the PC dump and the encoding of those tests; rooms with no tests stay unknown.

From `save-history/` (notes beside the saves, `<save>.md`; `diff-saves.ts` prints them):

- [ ] Obstacle flags: in Durham Cave, bits in 0x10A4-0x10A5 and 0x10C4-0x10C5 set as rocks were moved and paths
      cleared (#18-#20). Per area, one bit each? Two bits of 0x10C4 cleared again after the Minotaur (#21). Baked
      Plains used 0x10A4 bit 3 and 0x10A8-0x10A9, cleared after Beast Man (#27-#28); Liligue Cave 0x10A4, 0x10A8 and
      0x10C4-0x10C6, cleared on leaving (#34-#36). So 0x10A4-0x10C7 is probably the current area's, reset on leaving.
- [x] 0x2CC (u32?) is the battle count: +1 per fight, the two tutorial fights in Liligue's item shop included (#30).
- [ ] 0x2D0 rose at #2, #10 (a fight with no EXP), Beast Man (#28) and once per Liligue tutorial fight (#30), but not
      at the Minotaur, Valmar's Tongue (#36) or random fights. Fights that end by event rather than a win? Did Beast Man end in a cutscene?
- [ ] 0x2D8 rose at #3, #10, #17, #26 and #32, each after a save was loaded: load count, or game overs? Load and save at once.
- [ ] `flags.json` 0x10D0 bit 0, the guide's "Approached Valmar's Tongue (New Valmar, Room of Chaos)", was set in
      Liligue Cave before the first Valmar's Tongue (#35). Wrong location in the guide, or shared with the rematch?
- [ ] Agear's Poff Nut isn't in the guide's Collected Items; its flag is probably 0xF36 bit 1 or 0x10D5 bit 3 (#26).
- [ ] Skill slots follow level: 1 below 10, 2 from 10 (every character, levels 1-16). Every 10 levels up to 6 at 50?
      If so, Game rules could tie them to level like EXP.
- Probably: 0x2B4 (u16) the music playing (0xFFFF none), 0x2EC camera distance (0x888 in inns), 0x2F0 facing angle
  (65536 a turn; 8192 at inn save points).

Left out on purpose: plot events (edited), party members and boss flags (the guide says they soft-lock or crash), the name at
+0x00 (unused).

## UX ideas (from the UX audit)

- [ ] Masonry layout: windows no longer stretch, but a grid row is still as tall as its tallest window, so the page
      stays long (about 5,100px with a late save, 5,800 before the egg and book windows merged). CSS columns would pack them but flow top to bottom (characters down
      one column); wait for `grid-lanes`/masonry, or order the windows by hand.
- [x] Problems list by Download: lists every invalid field and links to it, so the browser's first validation bubble
      needn't be off screen.
- [ ] Section headings or jump links (Characters, Items, Abilities).
- [ ] Tooltips carry real information (options, item descriptions) but don't show on touch screens: a visible note
      under the options, and item descriptions on tap.
- [x] Per-row reset: the Changes dialog has a reset button for each edited field (Reset all remains available).
- [ ] 320px wide screens still overflow by about 38px (360 and up fit), and at 390 a character's HP/MP/SP value and
      max wrap onto two lines.

## Known shortcuts (`ponytail:` comments)

- [ ] VMU images: the first Grandia save on the card is edited; add a picker if people keep several (`file.ts`).
- [ ] `?css=boring` paints the game theme for a moment first (`main.ts`).
