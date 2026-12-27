# TODO

## Kieran

- Perpetually update the important save list

## Check in the game

- [x] Edited saves load on a real Dreamcast or an emulator (the README TODO), not only the PC version: six in Flycast,
      PC game data under a Dreamcast save's header (`replaceData`). With the PC header left on, the game calls them corrupted.
- [ ] World map, ruined (room 1040, `reference/`'s `world-map-1040`): screenshot it with F8 in Flycast in a save played to
      it, any time after the New Valmar appears (story 37700). The one there is from a save with its story edited, and
      has CYRUM KINGDOM, SOUTH over St. Heim and PILGRIM ROAD over the Raul Hills. If a played save shows them there too,
      it's the game's doing: either way, correct the note above `WORLD` in `scripts/extract-models.py`.
- [ ] World maps, the two places no screenshot names yet: CECEILE REEF, POINT on Garlan's map and CYRUM KINGDOM, SOUTH on
      East Silesia's before it's ruined. One shot of each once it's open, to check its dot in `WORLD`.
- [x] Play Time rate: 30 frames a second, as Cofeiini's guide says (a PC save shown as 18:52:05 holds 2037750).
- [x] Max HP vs HP: the labels are right; Max HP (+0x1C) is the max before skills. The game adds equipped skills on
      load (Garlan Inn PC save: Ryudo 2098 / 1298 with Life Up 5 shows 2098/2098; Elena 2015 / 1263 shows 2015/2063). Max
      sets both to 9999 and the game shows 9999/9999 even with Life Up, so it caps there.
- [x] Golden Potion and Indigo Potion: the game's item table settles it (0xB41 Indigo, 0xB4B Golden).
- [x] Party in the Saves window: its heads show the save's own party (`partyOf`, 0xFB4: a bit per character in `CHARACTERS`
      order from 0x80), so Elena shows while she travels with Ryudo (#5). One oddity: her bit stayed after she
      left at #36.
- [x] King Roan's party bit is 0x02, first set at #174, the save he joined (0xFB4 0xC0 -> 0xCA; the 0x08 is Tio, back).
- [x] King Roan: rejoins at 0x8DCC ("Fought Valmar Young", Cyrum Kingdom after Valmar's Moon, per the GameFAQs
      walkthroughs in `dump/gamefaqs/`); neither Roan shows from his goodbye (0x62D4) until then.
- [ ] But he isn't in the party at 0x8E94 (#173), and is at 0x8F5C (#174). `JOINS` has 0x8DCC, so Hide spoilers may show him
      a little early: is he back, and named, by then?
- [ ] Mareg dies before that return (GameFAQs walkthroughs), so he could hide again: find the story point. Between 34900
      (0x8854, #170) and 36250 (0x8D9A, #171, gone).
- [x] PC saves: the load menu shows a renamed save point, so it reads the name from the data, not the header's copies
      at 0x12 and 0x70 (which `writeName` leaves alone).

## Fields from Cofeiini's guide (Steam, "Dissecting Grandia 2 save data for editing", in `dump/other_steam_save_guide.txt`)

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
- [x] Unlock rule: a book's last skill (BookLvl 15) opens once the book's other skill levels add up to 15. Adventure Book's
      reached 15 at #30 and its last, Pirate's Ring, was bought by #35. Below 15 the Power Up menu shows it greyed with
      no price: at level 7, with 87,339 SC to spend, the four other skills have one (the old `upgrade-book-1`
      screenshots, in git before 1e01332). `src/unusual.ts` notes one learned early.

- [x] Save point names per room: scraped from the PC version's uncompressed map scripts (`src/room-names.json`).
- [x] Location: moving to a room puts the player on its save point (`src/save-points.json`, 52 rooms).
- [x] Location: rooms without a save point use their first door's entrance (`src/entrances.json`, map script header
      slot 1). 223 of 255 rooms have a position; the world map and story scenes keep the old one.
- [x] Location: entrance positions load fine in the PC version (a few rooms tried): no exit or cutscene fires, and
      the camera's tilt and turn (0x2EC, 0x2F0) didn't need setting. A room whose story trigger sits on its door could
      still fire one.
- [x] Location: save points checked against where save-history #1-125 stood: 31 of the 52 rooms, 70 spots, all within
      60 units across and about 10 in height.
- [ ] Location: entrances are only partly checked. 171 rooms use one; the saves cover 7, all inns, saved at the
      innkeeper 150-480 units away: the same height in 6 (Carbo Inn's 75 is no other room's), 25 off in Cyrum Inn (a
      step?). To do: load some non-inn rooms in the game, big outdoor ones with uneven ground, and note which. Loaded fine
      in Flycast, where you come in from the world map: 2400, 3820, 6010, 8000, 9000.

- [x] Chest tracker: Metadata's Pickups button lists the guide's 375 (`src/flags.json`, `src/pickups.ts`) by place,
      collected or missing, view only. Bit order: the guide's "bit 1" is the high bit (0x80), checked on Witt Forest Path.
- [ ] Chest tracker, more: show what the guide's 23 plain "Treasure Chest"s hold (known now: `pickups` in
      `src/room-models.json`, by bit) in the Pickups window, and putting a missed or one-time chest back by clearing its bit, untried in the game.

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
      Naga Queens (#145). Switches, very likely: one toggle in Valmar's Body cleared 0x10C4 bit 2 (#155), when beaten
      enemies' bits only clear on leaving, and the five fights before it changed nothing there (#154). To settle it: flip
      that switch back and save, and see bit 2 return. On Valmar's Moon 0x10AC-0x10AD had 13 bits for 13 fights in room
      48 (#169-#170) and 0x10A8 those of room 32, one row before 0x10A4 + room / 4.
      In the Raul Hills' special stage, unlike #85-#87, going into the maze in Raul Hills 1 and back clears Raul Hills 2's
      bits and brings the enemies back with the same ones (#181-#188); 0x10C4 bit 6 stays until leaving for Cyrum (#189).
- [x] 0x2CC (u32?) is the battle count: +1 per fight, the two tutorial fights in Liligue's item shop included (#30).
- [ ] 0x2D0 rose at #2, #10 (a fight with no EXP), Beast Man (#28) and once per Liligue tutorial fight (#30), but not
      at the Minotaur, Valmar's Tongue (#36), the Eyeball Bats (#55), Valmar's Eye (#63), Crimson Tails (#117) or
      random fights (none in 19 at #39-#46). Fights that end by event rather than a win? Melfice's in Cyrum, which
      does, raised it (#108). So did the Tio Clone's (#147), which pays EXP and coins; the Leck Guarder's (#142), the
      Naga Queens' (#145) and the Valmar Fly's and Youngs' (#171) didn't. Did Beast Man and the Tio Clone end in a
      cutscene?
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
      Since he joined (#174) his move levels, skills and gear are his own, and Roan's stay as they were, while EXP, level
      and stats still match in every save compared to #190. Still to find: which of the two EXPs the game reads.
- [x] Seeds add straight to the stored stat (+10 max HP, +3 to a stat, #69), with no count of those used. Up to #68 every
      character matched the level table exactly (`levelStats`), so in an unedited save anything beyond it is Seeds.
- [x] A level up keeps what Seeds added, as the editor does (`followLevel`): Ryudo at 26 is still +10 max HP and +3
      Strength over the table (#71).
- [ ] 0x302 (0 -> 0x11) and 0x58C (Mareg's block +0x68, 0 -> 6) changed for the first time at #71; 0x302 went
      to 0x01 at #87, back at #88, 0x01 again at #97, 0x11 at #104, 0x01 at #107, 0x11 at #132, 0x01 at #142,
      0x11 at #154, 0x01 at #156, 0x04, a new value, at #170, 0x01 at #177, 0x14, another, at #179 and 0x01 at
      #180. What are they?
- [ ] Does a Seed of Life raise current HP when below full too? Both were full at #69.
- [x] A character who leaves the party has accessory, Mana Egg and skill books unequipped into the inventory; weapon
      and armor stay (Elena at #36 and #57, Millenia at #63). One who leaves for good keeps only the weapon: Roan (#110),
      Mareg (#171), and Millenia by #165.
- [ ] 0xFB9, 0xFCD, 0xFD7-0xFD8 and 0xFFE are set in Mirumu and cleared in Lumir Forest (#43, #45, #46), and 0xFC0
      and 0xF3E change between Mirumu Village and its inn (#48-#56): room state, like the enemy bits? #111 (load
      #110, save at once) moved 0xFD8, so loading or time sets it, not play. 0xFDC joins them in Garlan (2,
      then 1 with the story, 0 on leaving, #118-#123).
      0x10EC-0x10EF looks like a float (0, 53.2, 7.06, 75.2 at #58-#63; 91.9, 26.2, 41.3 at #153-#155).
- [ ] 0x10F1 is a party member's number, set by the game at each save: 1 Elena, 2 Millenia, 3 Roan, 4 Tio, 5 Mareg,
      6 King Roan (first at #174, the save he joined), always someone in the party (124 of 124 in #1-175). 0
      (Ryudo?), 7 (nobody?) and 8 (once, #97) are unexplained. Tried on the PC version with copies of #165: 0-8,
      128 and 255 all load with nothing visibly different, and 7, 128 and 255 were replaced on saving again. Not the last to speak (after a scene Mareg ended, it said Tio). Six saves in a row
      from one visit to the save menu gave 5, 7, 5, 7, 5, 7, so maybe not random either. What is it for?
- [x] A Mana Egg's level is the sum of its spells' stars: Soul starts with 19 and the guides start it at level
      19 (#119), and Gravity at 40 had learned everything up to level 30 and nothing the guides put at 40 or 50 (#125).
      Check against the game's menu: Soul should show level 30 and Gravity 40.
      Confirmed over #1-128: a spell's slot holds the egg level it needs in bytes 2-3, no learned spell is in an
      egg with fewer stars than that, and those locked at 40 and 50 turn up learned with exactly 40 and 50. Skill books
      work the same way (15).
- [ ] Tio and Mareg left 0xFB4 for scenes (#121, back at #122; #134-#135, back at #136; Tio at #173, back at
      #174) and kept their accessories, eggs and books, so unequipping is separate from the party byte.
- [ ] 0xEC7 counts minigame wins: in Cyrum 1 + arm wrestling wins (01 before any, 06 after all five prizes, #110-#114),
      in Nanan the walnut game's (1 after the first, #135, 5 after the fifth, #137), 0 on arriving there (#132). 0xEC6
      went 01 -> 02 along the way in Cyrum, held 0x14-0x46 in earlier areas, went to 0x14 on leaving Cyrum (#115), to 02
      with the first walnut win and stayed 02 after Nanan (#138-#150). What is it?
- [x] 0x2EC is the camera's tilt (65536 a turn: 0x888 is 12 degrees down, in inns, and 0x16C1 32, outdoors) and 0x2F0 its turn
      (signed), not a distance and the way the player faces: the game's save code (0x5FF850) copies them from 0x681FC4 and
      0x681FC8, which match the way its camera looks as it runs (`scripts/game-reader/`).
- Probably: 0x2B4 (u16) the music playing (0xFFFF none; 0x056E in Lumir Forest, 0x06A4 at Mirumu Inn on both visits).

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
- [x] Section jump links: the toolbar's Jump to, on narrow screens.
- [x] The options' tooltips show as notes under them on touch screens.
- [ ] Item descriptions on touch screens, where tooltips don't show: on tap?
- [x] Per-row reset: the Changes dialog has a reset button for each edited field (Reset all remains available).
- [x] 320px wide screens fit, and HP/MP/SP stay on one line.

## Known shortcuts (`ponytail:` comments)

- [x] VMU images: the VMU window picks which save on the card to edit (`#card-dialog`).
- [x] `?css=boring` no longer paints the game theme for a moment first (`index.html` hides the page until `look.ts` swaps sheets).

- [x] A 3D viewer of every room at /maps (`scripts/extract-models.py`, `src/viewer.ts`).
- [ ] /maps: each room's own light and fog (map script slot 25, not worked out; one light for all now), moving parts (the
      `.mnj`'s NMDM), flowing water, and what a room's script hides (all of it shows at once: Carbo's lightning).
- [ ] Maps, more: 6C10's floor has a stand-in texture (its own isn't in the files), 7000 has black patches not looked
      into. Walk a town in the game with the page open (it can follow the game now): the dungeon, both rooms of the Raul Hills,
      was right.
