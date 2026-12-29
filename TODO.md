# TODO

`#n` is a save in `save-history/`, whose notes are beside it (`<save>.md`; `diff-saves.ts` prints them). Finished items are in
git's history of this file.

## Kieran

- Perpetually update the important save list

## Check in the game

- [ ] World map, ruined (room 1040, `reference/`'s `world-map-1040`): screenshot it with F8 in Flycast in a save played to
      it, any time after the New Valmar appears (story 37700). The one there is from a save with its story edited, and
      has CYRUM KINGDOM, SOUTH over St. Heim and PILGRIM ROAD over the Raul Hills. If a played save shows them there too,
      it's the game's doing: either way, correct the note above `WORLD` in `scripts/extract-models.py`. For Flycast, put PC
      game data under a Dreamcast save's header (`replaceData`): with the PC header left on, the game calls it corrupted.
- [ ] World maps, the two places no screenshot names yet: CECEILE REEF, POINT on Garlan's map and CYRUM KINGDOM, SOUTH on
      East Silesia's before it's ruined. One shot of each once it's open, to check its dot in `WORLD`.
- [ ] /maps: walk a town with the page following the game, and see that the marker keeps to the ground and no people are
      marked as enemies. A dungeon, both rooms of the Raul Hills, was right.
- [ ] /maps' compass against the game's: while the page follows the game, turned with its camera, do both arrows and jewels
      agree, also in a town with its own north (Liligue, Cyrum), and does the page's change as you press the game's button?
- [ ] /maps following the game in Proton on Linux: written, never tried (README_dev.md says what to look at).
- [ ] /maps: check the skies, matched by eye (`SKIES` in `scripts/extract-models.py`), as each place comes up: is it that kind
      of country, and that time of day? Least sure: night at Garmia Tower (2801, 28F1), in Black Horns Appear (8060) and in
      Returning the Stolen Article (D020), murky green on Grail Mountain (8000-8050), dark red in Cyrum Kingdom, South
      (A000), sunset in Nanan (8C00, 8C70). A battle there shows the game's own choice behind it. The surface of Valmar's
      Moon (9C00, 9C04) has none: which is its?
- [ ] Entrances (`src/entrances.json`): 171 rooms without a save point put the player at one, only partly checked. The saves
      cover 7, all inns, saved at the innkeeper 150-480 units away: the same height in 6 (Carbo Inn's 75 is no other
      room's), 25 off in Cyrum Inn (a step?). Load some non-inn rooms, big outdoor ones with uneven ground, and note which.
      A room whose story trigger sits on its door could fire it. Loaded fine in Flycast, where you come in from the world
      map: 2400, 3820, 6010, 8000, 9000.
- [ ] Editing the story: going back a little to replay a scene is probably fine; skipping ahead misses what the scenes give
      (party members at 0xFB4, items, boss flags), which is how the guide's soft-locks happen. Try both, and word the
      warning from what happens.
- [ ] Special moves and the story: skipping ahead didn't open them for upgrading, though skill books and Mana Eggs can be maxed
      at any point with enough coins. The lock is the story counter, not a boss flag: a move's slot holds the story point it
      opens at in bytes 2-3 (all five that have one hold an exact point; Sky Dragon Slash's is 28600, opened between
      #126 and #127 with its slot unchanged). Set only the story of a copy of #126 to 28600 and see if it opens.
- [ ] Pick a chest up in the editor (Pickups, in Metadata), load the save beside it: it should be open already, and its three
      items in the bag. The bit and the counts are as the game leaves them, but no edited save has been tried.
- [ ] Put a missed or one-time chest back by clearing its bit (`src/flags.json`): does the game give it again?

## Story and characters

- [ ] King Roan and Hide spoilers: `JOINS` has him back at 0x8DCC ("Fought Valmar Young", from the GameFAQs walkthroughs in
      `dump/gamefaqs/`), but he isn't in the party at 0x8E94 (#173), and is at 0x8F5C (#174). Is he back, and named, by
      0x8DCC?
- [ ] Mareg dies before that, so he could hide again, as Roan does from his goodbye (0x62D4): find the story point. Between
      34900 (0x8854, #170) and 36250 (0x8D9A, #171, gone).
- [ ] The other joins in `JOINS` come from the guide: the map scripts that set each point could confirm them.
- [ ] Which Roan does the game read? King Roan's EXP, level and stats match Roan's in every save, before he joined (#174) and
      since, to #215; move levels did too until then. Moves, skills and gear are now his own, and Roan's stay as they
      were. If the game copies one over the other, the editor should change both together (Game rules) or say which
      counts.
- [ ] Describe the other 244 story points (`src/story.json`): the text the script shows around each `09 08 00` write might
      name it.
- [ ] Which story points each room is fine at: the map scripts test progress as ranges, so `extract-assets.py` could
      record the ranges each room checks and the location search could mark rooms that react to the current story. Needs
      the PC dump and the encoding of those tests; rooms with no tests stay unknown.

## Unknown bytes

- [ ] 0x10C4-0x10C7, cleared on leaving a dungeon as the beaten enemies are: switches and doors, very likely. No enemy's
      number reaches them, and bits go off as well as on inside one dungeon: 0x10C4 bit 2 after one toggle in Valmar's Body
      (#155), and several in the Birthplace of the Gods (#196). There, in 0x10C5, bits 7 and 2 come with the blue orb, 5 with
      the yellow and 6 with the red, the same both times through (#192-#195, and #199-#200 after the reset at #198). Bit 5 was
      off whenever the yellow orb was (#197, #200), and back on at #201, where Kieran may have lit it again on the way up (not
      remembered, and not worth a replay). In the Raul Hills bit 6 of 0x10C4 lasted from #177 until leaving for Cyrum (#189).
      In New Valmar they stay from room to room, where the enemies clear, and 0x10C5 bit 4 came with the two Valmar Magnas
      (#209), who open the door to the Core. 0x10C9 got five bits in New Valmar 2 (#206): more of the same?
- [ ] 0x2D0 counts fights run from (#193, where Kieran ran from one), and some story fights: #2, #10 (no EXP), Beast Man (#28),
      each Liligue tutorial fight (#30), Melfice's in Cyrum (#108) and the Tio Clone's (#147, which pays EXP and coins). It
      doesn't rise for other bosses, New Valmar's up to the Heart among them (#204-#215), or random fights won. So
      fights that end some other way than a win? Melfice's does: did Beast Man's and the Tio Clone's end in a cutscene?
- [ ] 0x10D0 bit 0 has been set since Liligue Cave, before the first Valmar's Tongue (#35). "Approached Valmar's Tongue" there?
      The guide gives it to the one in New Valmar, but that is 0x10CF bit 0 (#213).
- [ ] Gifts, which the guide's Collected Items leave out: Agear's Poff Nut is probably 0xF36 bit 1 or 0x10D5 bit 3 (#26). Both
      stay set from then on, so saves can't tell them apart: the map script that says '"Poff Nut" acquired.' in Agear
      could. The St. Heim man's nut (#91) came with 0xF36 bits 0 and 5 and 0xF39 bit 0, so 0xF36 is the likelier, and his
      son's in Cyrum (#93) with 0xF37 bit 7 and 0xF3A bit 7: a run of flags for people talked to or helped?
- [ ] 0x302 (0 -> 0x11) and 0x58C (Mareg's block +0x68, 0 -> 6) changed for the first time at #71; 0x302 went
      to 0x01 at #87, back at #88, 0x01 again at #97, 0x11 at #104, 0x01 at #107, 0x11 at #132, 0x01 at #142,
      0x11 at #154, 0x01 at #156, 0x04, a new value, at #170, 0x01 at #177, 0x14, another, at #179, 0x01 at
      #180, 0x11 at #197 and 0x01 at #199. What are they?
- [ ] 0xFB9, 0xFCD, 0xFD7-0xFD8 and 0xFFE are set in Mirumu and cleared in Lumir Forest (#43, #45, #46), and 0xFC0
      and 0xF3E change between Mirumu Village and its inn (#48-#56): room state, like the enemy bits? Loading
      #110 and saving at once (see #112's note) moved 0xFD8, so loading or time sets it, not play. 0xFDC joins them
      in Garlan (2, then 1 with the story, 0 on leaving, #118-#123).
- [ ] 0x10EC-0x10EF looks like a float (0, 53.2, 7.06, 75.2 at #58-#63; 91.9, 26.2, 41.3 at #153-#155). Of what?
- [ ] 0x10F1 is a party member's number, set by the game at each save: 1 Elena, 2 Millenia, 3 Roan, 4 Tio, 5 Mareg,
      6 King Roan (first at #174, the save he joined), always someone in the party (124 of 124 in #1-175). 0
      (Ryudo?), 7 (nobody?) and 8 (once, #97) are unexplained. Tried on the PC version with copies of #165: 0-8,
      128 and 255 all load with nothing visibly different, and 7, 128 and 255 were replaced on saving again. Not the last to
      speak (after a scene Mareg ended, it said Tio). Six saves in a row from one visit to the save menu gave 5, 7, 5, 7,
      5, 7, so maybe not random either. What is it for?
- [ ] 0xEC7 counts minigame wins: in Cyrum 1 + arm wrestling wins (01 before any, 06 after all five prizes, #110-#114),
      in Nanan the walnut game's (1 after the first, #135, 5 after the fifth, #137), 0 on arriving there (#132). 0xEC6
      went 01 -> 02 along the way in Cyrum, held 0x14-0x46 in earlier areas, went to 0x14 on leaving Cyrum (#115), to 02
      with the first walnut win and stayed 02 after Nanan (#138-#150). What is it?
- [ ] 0x2B4 (u16) is probably the music playing: 0xFFFF none, 0x056E in Lumir Forest, 0x06A4 at Mirumu Inn on both visits,
      0x0706 all through the Birthplace of the Gods (#191-#202), 0x07FB in New Valmar and 0x07FD in its Room of Chaos.
- [ ] Does a Seed of Life raise current HP when below full too? It adds 10 to both, but each was used at full HP (#69, #88,
      #98).

## Editor

- [ ] Edited saves `src/unusual.ts` still misses: a story past 39640, which no real save has (below), extra coins
      (`gamespot/grandia-ii.1407.dci` has exactly 99,999 SC, but up to 82,449 looks genuine), extra items, and stats above the
      level's. Look at items held before the story or their pickup's flag (`flags.json`) allows, pickups ticked in areas not
      reached, and what Seeds can add in total (steps of 10 and 3 seen). The online saves that look genuine
      (`reference/online-saves/`), many of them late, give ranges without waiting for this playthrough.
- [ ] Once browsers have `grid-lanes` (CSS masonry): try it in place of the windows that share a cell (`STACKS` in
      `ui/form.tsx`). Filling the shortest column would make a late save's windows up to 9% shorter, and a quarter with Show
      everything on, but windows change column as others grow.
- [ ] Item descriptions on touch screens, where tooltips don't show: on tap?

Left out on purpose: plot events (edited), party members and boss flags (the guide says they soft-lock or crash), the name at
+0x00 (unused).

## Maps

- [ ] Each room's own light and fog (map script slot 25, not worked out; one light for all now), moving parts (the
      `.mnj`'s NMDM), flowing water, and what a room's script hides (all of it shows at once: Carbo's lightning).
- [ ] 6C10's floor has a stand-in texture (its own isn't in the files), and 7000 has black patches not looked into.

## Known, but not in the code

- 0x10A4-0x10B5, beaten field enemies: enemy n is 0x10A4 + n / 8, bit 7 - n % 8. n is in the room's map script: header slot 9,
  120 bytes an enemy, u16 at +8 (0 has no bit). Every bit set in #1-#215 is an enemy of the area it was saved in. A room's numbers
  usually start at 1, 0x21, 0x41 and so on, in no fixed order (Raul Hills 1 has 0x21-0x37, Raul Hills 2 1-0x15), so rooms with
  their own keep them until you leave the dungeon. Walk-up bosses can have one too: the Guardians 0x27, the Dual Fists 0x47. Those
  clear too, but the boss flag (`flags.json`) keeps them from coming back (#198-#200). New Valmar 1, 2 and 3 each clear the one
  before's (#204, #208), but the Core's room and the Room of Chaos leave room 3's (#210-#215). In
  the Raul Hills' special stage, going into the maze and back clears them (#181-#188).
- 0x2EC is the camera's tilt (65536 a turn: 0x888 is 12 degrees down, in inns, and 0x16C1 32, outdoors) and 0x2F0 its turn,
  signed. The game's save code (0x5FF850) copies them from 0x681FC4 and 0x681FC8. Moving to another room works without
  setting them.
- A character who leaves the party has accessory, Mana Egg and skill books unequipped into the items (Elena at #36 and #57,
  Millenia at #63). One who leaves for good keeps only the weapon: Roan (#110), Mareg (#171), Millenia by #165, and Tio and King
  Roan (#210). Being out of 0xFB4 for a scene doesn't do it (Tio and Mareg, #121 and #134-#135; Tio, #173).
- Story 39640 (0x9AD8, Valmar's Heart beaten) is as far as a save goes. Zera is next, and none of the epilogue's rooms has a save
  point (`save-points.json`), nor could Kieran save there. #215 has it, and none of the 54 saves in `reference/online-saves/` is
  past it.
- Shops pay half an item's price (#203: 91,195 G for 182,390 G of gear).
- 0xFB4, the party (`partyOf`): Elena's bit stayed set after she left at #36.
- The PC load menu shows a save point's name from the data, not the header's copies at 0x12 and 0x70 (which `writeName` leaves).
