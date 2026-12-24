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
      show Ryudo alone while Elena travels with him. Use the save's own party once 0xFB4 is understood. It looks like
      one bit per character in `CHARACTERS` order from 0x80: Ryudo 0x80 always, Elena 0x40 (gone in Garmia Tower, #6-8,
      and while Millenia was out, #15-23), Millenia 0x20 (#15-23), Roan 0x10 (from #19), Mareg 0x04 (from "Mareg
      joined", #33). Confirmed at Aira's Space: 0xD4 -> 0xB4 as Millenia took Elena's place (#57), back to 0xD4 after
      Valmar's Eye (#63); it stayed 0xD4 when Elena rejoined in Lumir Forest (#38). But Elena's bit stayed after she
      left at #36, and the late `.dci` (Room of Chaos) has only Ryudo, Elena and Millenia (0xE0). Tio is 0x08
      (#110). Check King Roan's (0x02?) when he joins.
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
      PC save fits that, and so does this playthrough: Adventure Book's five reached 15 at #30 (4+5+3+3) and its last,
      Pirate's Ring, was bought by #35. Not yet seen refused below 15; with game limits, a level above 0 there could be checked.

- [x] Save point names per room: scraped from the PC version's uncompressed map scripts (`src/room-names.json`).
- [x] Location: moving to a room puts the player on its save point (`src/save-points.json`, 52 rooms).
- [x] Location: rooms without a save point use their first door's entrance (`src/entrances.json`, map script header
      slot 1). 223 of 255 rooms have a position; the world map and story scenes keep the old one.
- [x] Location: entrance positions load fine in the PC version (a few rooms tried): no exit or cutscene fires, and
      the facing angle and camera (0x2EC, 0x2F0) didn't need setting. A room whose story trigger sits on its door could
      still fire one.
- [x] Location: save points checked against where save-history #1-125 stood: 31 of the 52 rooms, 70 spots, all within
      60 units across and about 10 in height.
- [ ] Location: entrances are only partly checked. 171 rooms use one; the saves cover 7, all inns, saved at the
      innkeeper 150-480 units away: the same height in 6 (Carbo Inn's 75 is no other room's), 25 off in Cyrum Inn (a
      step?). To do: load some non-inn rooms in the game, big outdoor ones with uneven ground, and note which.

- [ ] Chest tracker: the guide's "Collected Items" sections list 375 pickups (chests and items lying about) as bits
      from 0x1004, each named with its room ("Treasure Chest (Witt Forest Path)", 0x1004 bit 5). Show per area what the
      save has collected and what's still out there (a checklist for completionists, and a way to re-open a missed or
      one-time chest). Parse the guide into JSON once (third-party data: credit it), or better, find the flags in the
      map scripts (slot 19 placed objects next to the save point's kind 6?) to get every chest with its room and contents.
      Bit order: the guide's "bit 1" is the high bit (0x80), checked on Witt Forest Path. Parsed into `src/flags.json`
      (with the guide's 15 walk-up boss flags); `scripts/diff-saves.ts` names them. Still to do: the editor window.

- [x] Story progress named (read only): one u16 counter, 388 points set by the map scripts (`src/story.json`).
- [x] Story progress picker: only those 388 points, under "Allow dangerous edits" with the location.
- [ ] Story progress in game: going back a little to replay a scene is probably fine; skipping ahead misses what the
      scenes give (party members at 0xFB4, items, boss flags), which is how the guide's soft-locks happen. Try both, and
      word the warning from what happens. Spoiler protection still follows the story as loaded, not as edited.
      Found so far: skill books and Mana Eggs can be maxed at any point with enough coins, but special moves open for
      upgrading as the story goes, and skipping ahead didn't open them. But the lock is the story counter, not a boss
      flag: a move's slot holds the story point it opens at in bytes 2-3 (all five that have one hold an exact point;
      Sky Dragon Slash's is 28600, opened between #126 and #127 with its slot unchanged). Check in the game why skipping
      didn't work: set only the story of a copy of #126 to 28600 and see if Sky Dragon Slash opens.
- [ ] Spoiler joins from the scripts: `JOINS` comes from the guide; the scripts that set each join point could
      confirm it, and find when King Roan rejoins (see "Check in the game" above).
- [ ] Describe the other 244 story points: the text the script shows around each `09 08 00` write might name it.
- [x] Story and room together: picking a story point offers its rooms in a popup (save point, else entrance).
- [ ] Which story points each room is fine at: the map scripts test progress as ranges, so `extract-assets.py` could
      record the ranges each room checks and the location search could mark rooms that react to the current story. Needs
      the PC dump and the encoding of those tests; rooms with no tests stay unknown.

From `save-history/` (notes beside the saves, `<save>.md`; `diff-saves.ts` prints them):

- [ ] Current-dungeon flags, reset on leaving (Durham Cave #18-#21, Baked Plains #27-#28, Liligue Cave #34-#36,
      Lumir Forest #38-#46, Mysterious Fissure #54-#55, Aira's Space #59-#63). They last from
      room to room in the St. Heim Mountains (#66-#71), four bytes a room: 0x10A4 the Base (room 0), 0x10A8 Halfway Up
      (16), 0x10AC the Caverns (32). They last between Raul Hills 1 and 2 too (#85-#87), but there room 0 has 0x10A8 and
      room 16 probably 0x10A4, so which bytes a room gets isn't always 0x10A4 + room / 4, though it is
      in the Underground Plant (rooms 0, 16 and 32, #104-#106). Going from Aira's Space 1 to 2
      (32 to 48) cleared them (#61). 0x10A4-0x10AF hold beaten field enemies, one bit each, the bit fixed per enemy
      rather than by the order beaten (two fights set 0x10A4 bits 0 and 3, #54): 20 fights, 20 bits in the Raul Hills
      (#85-#89), all cleared on leaving for Cyrum (#90), and 20 for 20 in the Underground Plant, one fight one bit at #39, #40 and #60, three
      at #59, ten at #45 (0x10A4 0x3F, 0x10A8 0x18, 0x10AC 0x50). So the Durham Cave bits first read as rocks moved were
      probably enemies too. 0x10C4-0x10C6 is reset the same way and held two of #61's six enemies (0x10A4 0x40, 0x10A7
      0x8C, 0x10C4 0x90), but gained 9 bits for #45's 10 fights on top of those ten: something else as well (chests
      that refill, rocks)? In the Underground Plant it filled up (0xFC) beside a bit for every fight, so not enemies there:
      switches? Three bits (0xD0) beside 16 enemy bits for 16 fights on Grail Mountain Road (#124) too. In
      Demon's Law it gained four bits round the three pillars (#144) and two more fetching two chests (#146), none for the
      Naga Queens (#145). Check by using one switch and saving.
- [x] 0x2CC (u32?) is the battle count: +1 per fight, the two tutorial fights in Liligue's item shop included (#30).
- [ ] 0x2D0 rose at #2, #10 (a fight with no EXP), Beast Man (#28) and once per Liligue tutorial fight (#30), but not
      at the Minotaur, Valmar's Tongue (#36), the Eyeball Bats (#55), Valmar's Eye (#63), Crimson Tails (#117) or
      random fights (none in 19 at #39-#46). Fights that end by event rather than a win? Melfice's in Cyrum, which
      does, raised it (#108). So did the Tio Clone's (#147), which pays EXP and coins; the Leck Guarder's (#142) and the
      Naga Queens' (#145) didn't. Did Beast Man and the Tio Clone end in a cutscene?
- [x] 0x2D8 is the load count: it rose at #3, #10, #17, #26 and #32, each after a save was loaded, at #38, #39, #40,
      #43 and #45, each after the game was restarted with no game over, never while it kept running (#41, #42, #44,
      #46), and at #62, a game over to Valmar's Eye and #61 loaded. The lost fight left nothing (0x2CC, EXP and items
      as #61's).
- [ ] `flags.json` 0x10D0 bit 0, the guide's "Approached Valmar's Tongue (New Valmar, Room of Chaos)", was set in
      Liligue Cave before the first Valmar's Tongue (#35). Wrong location in the guide, or shared with the rematch?
- [ ] Agear's Poff Nut isn't in the guide's Collected Items; its flag is probably 0xF36 bit 1 or 0x10D5 bit 3 (#26).
      Both stay set from then on, and both are set in the late `.dci`, so saves can't tell them apart: the map script
      that says '"Poff Nut" acquired.' in Agear could. The St. Heim man's nut (#91), also a gift and not in the guide,
      came with 0xF36 bits 0 and 5 and 0xF39 bit 0, so 0xF36 is the likelier. His son's in
      Cyrum (#93) came with 0xF37 bit 7 and 0xF3A bit 7: a run of flags for people talked to or helped?
- [x] Magic Power and Special Power add +10 a level (base 10 on the disc; levels 2 and 3 checked on the status
      screen), Life Up doubles from 50 (#25; level 5 +800, Roan 795 -> 1595 at #57): `SKILL_BONUS`. The stored current
      HP includes the bonus.
- [x] Skill slots follow level: 1 + level / 10, up to 6 (levels 1-19 in save-history, and 46-47 with 5 in the late
      `.dci`). With Game rules they follow the level, as EXP does (`skillSlotsFor`).
- [x] When Roan leaves (story 0x62D4) his weapon stays on him; armor, headgear and shoes come back to the items (#110),
      after the accessory, egg and skill books (#108).
- [ ] King Roan copies Roan's EXP, level, stats and move levels in every diff (#38-#46), but not equipment (Roan's
      new gear at #46 isn't in 0x5D0-0x5D6). Which does the game read, and does it copy one over the other? If it does,
      the editor should change both together (Game rules) or say which one counts.
- [x] Seeds add straight to the stored stat (+10 max HP, +3 to a stat, #69), with no count of those used. Up to #68 every
      character matched the level table exactly (`levelStats`), so in an unedited save anything beyond it is Seeds.
- [x] A level up keeps what Seeds added, as the editor does (`followLevel`): Ryudo at 26 is still +10 max HP and +3
      Strength over the table (#71).
- [ ] 0x302 (0 -> 0x11) and 0x58C (Mareg's block +0x68, 0 -> 6) changed for the first time at #71; 0x302 went
      to 0x01 at #87, back at #88, 0x01 again at #97, 0x11 at #104, 0x01 at #107, 0x11 at #132 and 0x01 at #142. What
      are they?
- [ ] Does a Seed of Life raise current HP when below full too? Both were full at #69.
- [x] A character who leaves the party has accessory, Mana Egg and skill books unequipped into the inventory; weapon
      and armor stay (Elena at #36 and #57, Millenia at #63).
- [ ] 0xFB9, 0xFCD, 0xFD7-0xFD8 and 0xFFE are set in Mirumu and cleared in Lumir Forest (#43, #45, #46), and 0xFC0
      and 0xF3E change between Mirumu Village and its inn (#48-#56): room state, like the enemy bits? 0x10F1 changes at
      almost every save, no pattern yet. #111 (load #110, save at once) moved 0xFD8 and 0x10F1, so loading or time sets
      them, not play. 0xFDC joins them in Garlan (2, then 1 with the story, 0 on leaving, #118-#123).
      0x10EC-0x10EF looks like a float (0, 53.2, 7.06, 75.2 at #58-#63).
- [x] A Mana Egg's level is the sum of its spells' stars: Soul starts with 19 and the guides start it at level
      19 (#119), and Gravity at 40 had learned everything up to level 30 and nothing the guides put at 40 or 50 (#125).
      Check against the game's menu: Soul should show level 30 and Gravity 40.
      Confirmed over #1-128: a spell's slot holds the egg level it needs in bytes 2-3, no learned spell is in an
      egg with fewer stars than that, and those locked at 40 and 50 turn up learned with exactly 40 and 50. Skill books
      work the same way (15).
- [ ] Tio and Mareg left 0xFB4 for scenes (#121, back at #122; #134-#135, back at #136) and kept their accessories, eggs and
      books, so unequipping is separate from the party byte.
- [ ] 0xEC7 counts minigame wins: in Cyrum 1 + arm wrestling wins (01 before any, 06 after all five prizes, #110-#114),
      in Nanan the walnut game's (1 after the first, #135, 5 after the fifth, #137), 0 on arriving there (#132). 0xEC6
      went 01 -> 02 along the way in Cyrum, held 0x14-0x46 in earlier areas, went to 0x14 on leaving Cyrum (#115), to 02
      with the first walnut win and stayed 02 after Nanan (#138-#150). What is it?
- Probably: 0x2B4 (u16) the music playing (0xFFFF none; 0x056E in Lumir Forest, 0x06A4 at Mirumu Inn on both visits),
  0x2EC camera distance (0x888 in inns, 0x16C1 at Lumir Forest's save point), 0x2F0 facing angle (signed u32: 0xFFFFC09D
  at #48; 65536 a turn; 8192 at inn save points).

- [x] Edited saves from online: `src/unusual.ts` notes what the game's own tables rule out (caps, EXP against level, stats
      below the level's, who can equip what, abilities learned before they open, story points and rooms that don't
      exist), and maxed gold or EXP far beyond the battles fought (0x2CC). Tried on the 48 different saves in
      `reference/online-saves/`: it flags the 9 plainly edited and none that look genuine, which have at most 309 EXP a battle and
      371,802 G.
- [ ] Edited saves it still misses: extra coins (`gamespot/grandia-ii.1407.dci` has exactly 99,999 SC, but up to 82,449 looks genuine),
      extra items, and stats above the level's. Look at items held before the story or their pickup's flag
      (`flags.json`) allows, pickups ticked in areas not reached, and what Seeds can add in total (steps of 10 and 3
      seen). The online saves that look genuine, many of them late, give ranges without waiting for this playthrough.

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

- [x] VMU images: the VMU window picks which save on the card to edit (`#card-dialog`).
- [x] `?css=boring` no longer paints the game theme for a moment first (`index.html` hides the page until `main.ts` swaps sheets).
