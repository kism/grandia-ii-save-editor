# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Browser-only Grandia II save editor: the user drops a `.VMS` save in, edits fields, and downloads the patched file.
No backend. Vite builds static assets and the Cloudflare Vite plugin turns them into an assets-only Worker (no `main`
or `assets` in `wrangler.jsonc`).

## Commands

pnpm (version pinned in `package.json` `packageManager`), Node from `.nvmrc`.

```bash
pnpm dev                 # vite dev server
pnpm lint                # biome check (pnpm format to fix)
pnpm typecheck           # tsc
pnpm test                # vitest, tests/**/*.test.ts in Node
pnpm test -t 'gold'      # a single test by name
pnpm build               # scripts/build.sh: tsc, then vite build into dist/
pnpm e2e                 # playwright vs `pnpm preview` on :4173; serves dist/, so build first
scripts/run-ci-local.sh  # everything CI runs, in order
```

First Playwright run: `pnpm exec playwright install chromium`.

## Architecture

- `src/save.ts`: pure save-format logic, no DOM, so Vitest can test it. `FIELDS` is the single table of
  `{ group, name, offset, type: 'u8' | 'u16' | 'u32' | 'f32', min?, max, gameMax?, frames?, extra? }`. The UI is generated from it, so adding a documented
  offset there is all it takes to add a field. Integers are little endian. The save point name is 32 bytes of printable
  ASCII, null padded, at 0x294; `writeName` also rewrites the header description at 0x10 (`GRANDIA2 <name>`, 32 bytes,
  space padded). Play Time (0x290) counts 1/60 s frames.
  - `load()` checks the VMS header and throws a message meant for the user: "GRANDIA2" at 0x00 (else another game's
    save, named by its description, or not a save at all), `GrandiaBupData` at 0x280 (one icon, so the data and every
    offset in `FIELDS` starts there), and the length the header claims (0x80 + 0x200 × icons + data size at 0x48).
  - The CRC at 0x46 is CRC-16/CCITT (XMODEM) over those used bytes with the field zeroed. `main.ts` warns on load if it
    doesn't match and calls `updateCrc` last before every download.
  - PC (Anniversary Edition) saves share the data from 0x280 but not the header: icon count 0, no CRC or data size,
    leftover memory in 0x90-0x27F. `isPc` spots them by the zero icon count; CRC, length, icon and header description
    are then skipped and the header is left byte for byte.
- `src/file.ts` `openFile`: whatever was dropped, as the VMS inside plus `pack()` to put an edited copy back into the
  same kind of file: a `.VMS` as is, a `.dci` (32-byte directory entry starting 0x33 + word-swapped VMS, its name must
  start GRANDIA2), or a 128 KB VMU image (the first `GRANDIA2*` file, via `src/vmu.ts`, which `scripts/vmu.ts` wraps
  as a CLI). A 108-byte `.VMI` gets pointed to its `.VMS`.
- Tests build saves with `tests/fixture.ts` (`vms()`, `dci()`, `emptyVmu()`), also used by e2e. `tests/file.test.ts`
  also round-trips every save in the gitignored `saves/` byte for byte when it exists (skipped in CI).
- `src/main.ts`: builds one `<fieldset>` per `group` inside `#editor` (reusing any `fieldset[data-group=…]` already in
  `index.html`, which is how the save point name input joins Metadata). Downloads write into a copy of the original
  bytes, so undocumented bytes are kept as they were. Range checks rely on native `min`/`max` form validation, and
  `write()` checks again.
- Offsets come from the Retro-Game-Save-Documentation repo (`dreamcast/grandia-ii`, originally for the PC/Steam saves)
  and Cofeiini's Steam guide (character stats, Hard Mode, every item; a copy is in the gitignored `dump/othersteam.txt`).
  Each character is a 0x6C-byte block from 0x308 (`character()` in `save.ts`), one fieldset each. Known deviation: Tio's
  current exp is 0x4CC, not the documented 0x3CC. Open questions about the data are in TODO.md.
- Exp: `LEVEL_EXP` in `save.ts` is the game's table (total exp at the start of levels 1-99, the same for everyone),
  ripped from `/BTL/SYS.AFS` and matched by every real save. With game limits on, `main.ts` keeps each character's
  Level, Exp and Remaining Exp in step: Exp moves the level, a level moves Exp to its start, Remaining Exp is read only
  and worked out. A save loaded out of step flags Exp invalid (`setCustomValidity`). The test fixture's characters
  are level 1 with 12 remaining for that reason.
- Spoilers: `storyProgress` (big-endian u16 at 0xEBC, only goes up) and `metCharacters` in `save.ts` decide which
  character windows show, from the guide's join points. Only one Roan: King Roan's window replaces Roan's from Roan's
  goodbye (0x62D4). "Hide spoilers" (`#hide-spoilers`, on by default) turns it off; a window
  holding an invalid value shows anyway. The test fixture sits late in the story so every window shows.
- Story progress is that one counter: map scripts set script variable 8 with `09 08 00 <u16>` and test it as ranges
  (`09 08 a0 <from> 09 08 c0 <to>`, from <= it < to). `src/story.json` (`storyPoint` in `save.ts`, extract script
  `story_points()`) lists the 388 values set (10000 a new game to 41800), each with the rooms that set it (nearly
  always one) and, for 144, the guide's "Plot Events" description (read from `dump/othersteam.txt` if present).
  Metadata's read-only Story row shows the last point reached and its room. Every real save sits on one, and every
  `JOINS` value is one. Story is a `FIELDS` entry (`bigEndian`, hidden row) set by `#story-select` in the Location
  and Story window: the 388 points. That select sits in a div, not a `<label>` (a label would take every option's
  text into its name), and keeps the WOFF text, which bitmapText.ts can't draw for a select.
- HP, MP and SP: `FIELDS` lists the value before its "Max", and `main.ts` puts the "Max" input on the value's row as
  "HP value / max", each input with its own `aria-label`.
- `MIN_SIZE` covers everything the editor reads, up to story progress at 0xEBC.
- `src/items.json`: the game's item table (name, description, type byte, keyed by save offset), ripped from
  `/WINDOW/XLS_DATA.AFS` entry 7 by `scripts/extract-assets.py` `items()`: 80-byte records, each item's count at
  0xAB4 + its record number. `tests/items.test.ts` holds `FIELDS` to it: one field per item, the game's names (except
  the two debug items), and each group matching the type byte. `main.ts` shows each description as the row's tooltip,
  and its menu icon (`icon`, the record's byte 62) as a `.item-icon` cell of `public/ui/items.png`: the top left of
  `/WINDOW/F_WINTEX.AFS` entry 10 (palette entry 0), 26px cells, 9 to a row.
- Location: area (0xEB9) and room (0xEB8), plus the player position X/Y/Z (`f32` fields at 0x2E0, step "any" so an
  untouched float writes back byte for byte), and story progress, in the Location and Story window, shown only while
  "Allow dangerous edits" (`#dangerous`) is ticked, with a warning, since the position isn't moved with the room.
  Unticking puts all six back as loaded, so the hidden window can't hold a change, and only a changed room is checked
  (an unlisted room a save loads in is fine). That one checkbox also lifts the game limits (below): off by default.
- Room names: `src/room-names.json` (`roomName` in `save.ts`), scraped by the extract script's `room_names()` from the
  PC version's uncompressed map scripts (`dump/Grandia II Anniversary Edition/data/afs/map/AARR/AARR.mdt`; the
  Dreamcast's are compressed in an unknown LZ variant). A map's first non-exit text label is its name, the one the
  game writes as the save point name: every real save matches, and `tests/file.test.ts` checks it. Moving the
  location renames the save point to the new room, unless the name was already something else.
- Positions: moving to a room sets X/Y/Z from `roomPosition` in `save.ts` (main.ts `followRoom`): its save point,
  else its entrance, else nothing (the world map and story scenes, 32 rooms). Going back to the room the save loaded
  in restores the loaded position (so unticking reverts it). Both come from the PC map scripts, whose header is
  (count, offset) pairs:
  - `src/save-points.json` (`savePoint`, extract script `save_points()`): slot 19 lists placed objects (32 bytes: u16
    id, u16 kind, f32 x y z) and kind 6 is the save point, once in each of the 52 rooms whose script has the "Save
    Game" menu and in no other room. The other 9 rooms with that menu are inns (the innkeeper saves). Real saves stand
    within 100 units of theirs (`tests/file.test.ts`).
  - `src/entrances.json` (`entrance`, extract script `entrances()`): slot 1 lists where you appear coming from each
    source room (u16 source, u16 0, f32 x y z, f32 facing, f32 camera, i16 i16 i32 flags); the first door (flags <0,
    0|1, -1, not at the origin) is taken. The rest look like cutscene spawns. Untested in game.
  - The location search shows each row's kind as an icon (`.save-point`: the menu's VMU, `public/ui/save-point.png`;
    `.entrance`: its figure on a pad, `public/ui/entrance.png`, both from F_WINTEX entry 7; 💾 and 🚪 in the boring
    sheet), names it in the row's `aria-label` (which the search also matches), and explains both above the list.
- Equipment: six u16 slots per character at +0x40 (weapon, armor, headgear, footwear, accessory, Mana Egg; `slot` in
  `FIELDS` is the item type 4-9 each holds) store the item's record number, its save offset less `ITEM_SAVE`
  (0xAB4); 0 is empty. Their number rows stay hidden: each character window's Equipment button (showing the equipped
  items' icons) opens `#equip-dialog`, a picker like Search locations, with the slots above a list of what fits the
  chosen one. `equipOptions` in `save.ts` lists it: with game limits, only what the game lets that character equip,
  from `equip` in `items.json` (the first byte of the 28-byte stats record each equipment record points to at +68,
  bit n for character n in `CHARACTERS` order); without, any item of the type. Every real save's equipment passes
  (`tests/file.test.ts`). Both pickers share `dialog.picker`/`.picker-list`/`.picker-close` styles, `scrollArrows` and
  the close handling. Equipping doesn't touch the item counts.
- Moves, magic and skills: `src/magic.json` (`ABILITIES`, extract script `magic()`) is `/WINDOW/XLS_DATA.AFS` entry
  4, 108-byte records keyed by number: spells 1-40, then each character's moves in six-record blocks from 61 (name at
  +2, description at +68). `src/skills.json` (`SKILLS`, `skills()`) is entry 6, 104-byte records (name +0,
  description +64). The save holds blocks of 4-byte slots (ability, level 0-5, then the game's own data such as unlock
  points), `ABILITY_BLOCKS` in `save.ts`: moves (one block per character from 0x5FC), Mana Egg magic (18 slots per egg
  from 0x6EC, item table egg order, tutorial eggs included) and skill books (`BOOKS`, 6 slots per book from 0x9D4,
  Book of Learning last). `src/abilities.json` (`STARTING`, `starting_abilities()`, entries 3, 2 and 5) is what a new
  game puts in every block, byte for byte; play only raises levels, which every real save confirms
  (`tests/file.test.ts`) and the release skills guide (`dump/gamefaqs/10151.txt`) agrees. So `abilityOptions` offers,
  with game limits, just the slot's own ability (main.ts shows it in a disabled select, only the level editable), and
  without, any of the kind. Those `FIELDS` carry `picker` and their rows stay hidden (unless invalid). Buttons: Moves
  and Skills in each character window, one per egg (Mana Egg Magic) and per book (Skill Books), all on
  `#slots-dialog`. The test fixture starts every block as a new game does.
- Equipped skills: six per character, the book at +0x4D (its item record number, `BOOK_RECORD` + n, 0 for none) and
  which of its skills at +0x53 (the guide puts these a byte early). The Skills picker chooses both at once from every
  book's skills (only learned ones, level 1+, with game limits).
- Input widths: `main.ts` sets `--digits` on each number input from its field's `max` (2 for items, 10 for u32), and
  both sheets size `fieldset input` from it. The save point name fills the row instead. `AREAS` in `save.ts` names the guide's areas;
  `src/maps.json` (extract script `maps()`, from the disc's `/MAP/AAAARR.AFS` names: area, room in hex) lists every
  room, and `roomExists` makes any other room invalid. Every real save sits in a listed room. The test fixture is in
  Carbo Village room 0x10, like the real Carbo Inn save. `save.ts` imports it `with { type: 'json' }` for Node
  (Playwright loads the fixture, and so `save.ts`, outside Vite).
- Items: the hand-picked useful ones always show; the rest are `extra` and their rows show only with the "Show every
  item" checkbox (`#all-items`), or when the save holds an invalid value there. That is decided on load and toggle,
  not while typing, so a row doesn't vanish mid-edit. `fieldset label[hidden]` needs its own `display: none` in both
  sheets.
- `public/ui/` is ripped from the game disc by `scripts/extract-assets.py` (uv, run by hand, not in CI). The font is
  24px pixel squares, so keep text sizes at multiples of 24px. Portraits hang off `legend[data-face]`, set in
  `main.ts` on each character's fieldset (King Roan uses Roan's). The script also writes `public/favicon.png` (Ryudo's 32px save
  icon from `/WINDOW/SAVEICON.AFS`) and `public/icon-512.png` (the same, upscaled, for the manifest). Once a save
  loads, `main.ts` swaps the tab icon for the save's own header icon (`save.ts` `icon()`), and back on a bad file.
  `style.css` turns off macOS text smoothing at whole device-pixel ratios (as subnet-calculator does), which
  otherwise thickens and blurs the pixel glyphs.
- `src/bitmapText.ts` (ported from ../subnet-calculator, minus stipple) always draws the game font: a full-viewport
  canvas draws every glyph from `public/ui/Grandia24.png/.json` over see-through WOFF text. Baselines round to a whole
  CSS pixel first, as Chrome does, so at 1x/2x it is pixel-identical to the WOFF; at fractional ratios (1.25x) it stays
  crisp where the WOFF blurs. Text shadow comes from `--text-shadow`, because the real `text-shadow` is off in that
  mode. The file input's shadow-DOM text can't be drawn, so it stays on the WOFF.
- The top-right "Switch to boring CSS" / "Switch back to fun CSS" button (`?css=boring`, `main.ts` `applyCss`,
  `aria-pressed`) disables the page's own stylesheets, adds `src/boring.css` (the plain pre-theme sheet) and stops the
  bitmap text.
- Item caps: 99 (more crashes the game when selling), always. Fields can also have a `gameMax`, applied by
  `limit(f, gameLimits)` while "Allow dangerous edits" (`#dangerous`, off by default) is unticked: books and eggs 1
  (regular play gives one of each), level 99, HP 9999, other stats 999, skill slots 6. `main.ts` sets each input's
  native `max` from it and passes it to `write()`. A field whose limit is 1 (books and eggs within game limits, Hard
  Mode always) shows a checkbox instead of its number input; the hidden number input stays the value read and
  written, and comes back (invalid) if the save holds more than one.

## Conventions

- Biome: single quotes, no semicolons, 120 columns. It also lints CSS. `noDescendingSpecificity` is why the
  `#file` rule sits at the end of `style.css`.
- A CSS `display` on an element overrides its `hidden` attribute. `#editor` uses `form:not([hidden])` for that reason.
- `ponytail:` comments mark deliberate shortcuts and their upgrade path.
- Custom domains live only in `wrangler.jsonc` `routes`, because deploys replace any domain added in the dashboard.
  Deploy steps are in README_dev.md.
