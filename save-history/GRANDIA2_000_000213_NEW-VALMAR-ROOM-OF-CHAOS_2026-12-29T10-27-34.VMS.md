Valmar's Tongue beaten, and back at the save point in the Room of Chaos. No load. One fight, 6,000 EXP, 8,000 SC and 2,000 MC:
everyone to level 56. Potion of Azure, Indigo Potion, Golden Potion and Starlight Tiara. 5,700 SC: Move Recover 0 -> 5, on Ryudo in
place of Defensive, and Starving Tongue 4 -> 5.

- 0x10D0 bit 3, Valmar's Tongue, as the guide has it. 0x10CF bit 0 came with it: "Approached Valmar's Tongue", which the guide
  has a byte too far, at 0x10D0 bit 0. `flags.json` is corrected. 0x10D0 bit 0 has been set since #35.
- No enemy bit, as this room's enemies have no numbers. 0x2D0 doesn't move.
- 0x10F1 07 -> 02 (Millenia).
