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

- [x] Per-character stats, level and skill slots (with the game's caps under "Game limits").
- [x] Hard Mode as a checkbox.
- [x] Every item, the ones past the hand-picked set behind "Show every item".
- [ ] Maybe: move, magic and skill levels (0-5). Their types index lists the guide doesn't give, so levels only.

- [x] Save point names per room: scraped from the PC version's uncompressed map scripts (`src/room-names.json`).
- [x] Location: moving to a room puts the player on its save point (`src/save-points.json`, 52 rooms).
- [ ] Location: a position for rooms without a save point: inns (9, saved through the innkeeper; Carbo Inn's real
  save stands at 560.87, 75, 178.4) and the rest, from a door's entry spot. Map script header slot 1 has 32-byte
  records (1 in the Room of Chaos, 4 in Carbo Inn) that may be entrances. Camera mode and rotation (0x2EC, 0x2F0)
  may need setting too.

Left out on purpose: plot events, party members and boss flags (the guide says they soft-lock or crash),
collected-item flags (hundreds of bits), equipment slots (index a full item list), the name at +0x00 (unused).

## Known shortcuts (`ponytail:` comments)

- [ ] VMU images: the first Grandia save on the card is edited; add a picker if people keep several (`file.ts`).
- [ ] `?css=boring` paints the game theme for a moment first (`main.ts`).
