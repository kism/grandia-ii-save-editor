Saved in Flycast (Dreamcast), not the PC version: a real VMS header (icon, CRC), unlike every save before it. Played
there for the arm wrestling, because Flycast handles the analogue triggers better.

- Gained Gold Feather and Silver Freeze (arm wrestling prizes, 2 wins).
- 0xEC6-0xEC7 01 03 -> 02 05. #112 (PC) moved 0xEC7 01 -> 03 with a Hero's Elixir and a Revival Gem, so 0xEC7 counts
  arm wrestling wins (see #114). 0xEC6 held other values in earlier areas (0x14-0x46), so it's probably per-area state;
  0xEC8 has been 0x0A since Cyrum (#110).
- 0x2D8 +1 again: the load count, also across versions (a PC save loaded in Flycast).
- 0x10F1 01 -> 05.
