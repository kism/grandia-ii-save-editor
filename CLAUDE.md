# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Browser-only Grandia II save editor (PC Anniversary Edition and Dreamcast): the user drops a save in, edits it, and
downloads the patched file. No backend, and the editor is Preact with signals: Vite builds static assets and the Cloudflare Vite plugin turns
them into an assets-only Worker, configured in `cloudflare.config.ts` (the `cf` CLI's; no Wrangler).

## Commands

pnpm (version pinned in `package.json` `packageManager`), Node from `.nvmrc`.

```bash
pnpm dev                 # vite dev server
SAVES=<dir> pnpm dev     # ...listing that folder's saves; saving writes back, old file kept as .<time>.bak
pnpm lint                # biome check (pnpm format to fix)
pnpm typecheck           # tsc (Vite doesn't typecheck)
pnpm test                # vitest, tests/**/*.test.ts in Node
pnpm test -t 'gold'      # a single test by name
pnpm build               # scripts/build.sh: tsc, then vite build into .cloudflare/output/
pnpm e2e                 # playwright vs `pnpm preview` on :4173; serves the last build, so build first (and `pnpm dev`, yours if running)
pnpm e2e -g 'Equipment'  # a single e2e test by name
scripts/run-ci-local.sh  # everything CI runs, in order (formats too)
node scripts/watch-save.ts <save>  # copy each new version of a save into save-history/ (committed) while playing, and
                         # say what can still be missed for good at that point in the story, and which of the
                         # party's gear and skill slots are empty with something spare for them (scripts/reminders.ts)
node scripts/diff-saves.ts save-history/  # what changed between consecutive saves (or <a> <b>); unlabelled bytes are unknown
                         # a <save>.md beside a save (what happened in play, what it explains) prints with its diff
node scripts/check-times.ts [dir]  # how likely a folder of snapshots (save-history/ by default) is one playthrough, in order, with
                         # accurate times: file name times against play time and load count
uv run scripts/menu-matte.py A.png B.png OUT.png  # a game menu without the scene behind it, from two screenshots (see its help)
node scripts/compare-shots.ts [name]  # with pnpm dev running: a reference/ screenshot crop beside the editor's counterpart, zoomed, into gitignored compare/
```

First Playwright run: `pnpm exec playwright install chromium`.

Regenerating the data ripped from the game (by hand, not in CI; needs uv and the gitignored `dump/`):

```bash
uv run scripts/extract-assets.py "dump/Grandia II (USA)" "dump/Grandia II Anniversary Edition"
git checkout public/ui/Grandia24*.json public/ui/grandia*.woff2   # rewritten every run; keep unless the font changed
pnpm format
```

The first argument is the Dreamcast disc (`public/ui/`, the battle meter's heads in `party-icons.png`, favicons, `src/items.json`, `maps.json`, `magic.json`,
`skills.json`, `abilities.json`, `level-gains.json`). The second, the PC install, adds what comes from its uncompressed map scripts
(`room-names.json`, `save-points.json`, `entrances.json`, `story.json`), the font's French, German and Japanese
glyphs (`Grandia24-ja.*`, `grandia-ja.woff2`), and from its `content/data/text/<lang>/strings.txt` the game's text in
each language (`src/i18n/<lang>.json`: item, magic and skill names and descriptions, rooms and areas, keyed by the
English; the game keys most lines by FNV-1a of the English). `--all OUT_DIR` dumps every `/WINDOW` texture when
hunting for new art.

`uv run scripts/extract-models.py "<PC install>"` (two minutes; also by hand) makes the /maps page's models (below) and its compass
(`public/ui/compass*.png`).

## Architecture

### `src/save.ts`: the save format (no DOM, so Vitest covers it)

- `FIELDS` is the one table of every editable value: `{ group, name, offset, type: 'u8'|'u16'|'u32'|'f32', min?,
  max, gameMax?, frames?, extra?, slot?, picker?, bigEndian? }` (each flag is documented above `Field`). `ui/form.tsx`
  builds the whole form from it: one `<fieldset>` per `group`, one number input per field. Adding a field is adding a
  row here. Offsets are file offsets; everything is little endian except story progress.
- `load()` validates and throws messages meant for the user: "GRANDIA2" at 0x00 (else another game's save, named by
  its description), `GrandiaBupData` at 0x280, and the length the header claims. `MIN_SIZE` covers everything read.
- The VMS header's CRC (0x46, CRC-16/CCITT XMODEM over the used bytes with the field zeroed) is rewritten by
  `updateCrc`, last, before every download. `writeName` also rewrites the header description at 0x10 as the game does.
- PC saves share the data from 0x280 but not the header (icon count 0, no CRC or size, junk in 0x90-0x27F). `isPc`
  spots them, and CRC, icon and description are then left alone. Their length must be exactly `PC_SIZE` (4608), as
  the game writes it; anything else is damaged. The PC version also loads Dreamcast-format saves.
- Downloads write into a copy of the original bytes, so undocumented bytes survive. An unedited download of any real
  save is byte for byte identical (`tests/file.test.ts`).

### `src/unusual.ts`: signs of an edited save

`unusual(view)` lists what the game's own tables rule out, plus maxed gold and EXP far beyond the battles fought, shown under the status line (`#unusual`)
for the save as loaded: only a note, apart from Issues and Game rules. No genuine save may turn up in it
(`tests/unusual.test.ts` runs all of `save-history/`), so a rule one breaks is wrong and goes. `reference/online-saves/`
holds other people's, edited and genuine, to try rules on: a folder per site, each with its `CREDITS.md`.

### `src/file.ts`, `src/vmu.ts`: containers

`openFile` turns whatever was dropped into the VMS inside plus a `pack()` that puts an edited copy back into the same
kind of file: a `.VMS` as is, a `.dci` (32-byte directory entry, then the VMS word-swapped), or a 128 KB VMU image
(the `GRANDIA2*` file `pick` names, else the first; `card` lists them all, and `empty`, the game's free slots). The
game's 10 save slots are files `GRANDIA2_000`-`GRANDIA2_009` (`SLOTS`; `"%s%03d"` in `/BIN/GR2TITLE.BIN`, which tries
0-9), any of them may be missing, and each is 9 blocks. `addFile` (`vmu.ts`) writes a new one as the game does: blocks
from the top of free space down and a directory entry with the time in BCD, checked byte for byte against a card the
game saved to (`tests/vmu.test.ts`, with the gitignored `dump/` cards). A `.VMI` is pointed at its `.VMS`.
`scripts/vmu.ts` is a CLI over `vmu.ts`. `replaceData` (`save.ts`) puts another save's game data, PC or Dreamcast, under
a Dreamcast save's header and icon.

### `src/editor.ts`: the open save's state (no DOM, so Vitest covers it: `tests/editor.test.ts`)

- A signal per field, by its index in `FIELDS`: `values[i]` holds the text as typed (a half-typed number reads as empty),
  `loaded[i]` the text it was loaded with. Beside them the name, the file (`original`), the four options, and what follows
  from them all: `changed`, `pending` (Download lit), `unsaved` (leaving asks first), `met`, `invalid`.
- Everything that changes a save is a function here: `edit(i, value)` is a value as if typed, with what follows it (level,
  EXP, slots and stats together; equipped eggs in and out of the count; the room moving the player and the name), and
  `equip`, `moveTo`, `max`, `recover`, `reset`, `setGameRules`, `setDangerous`, `openBytes` and `pack`. Components only read
  signals and call these.
- `rowShows` and `windowShows` say what isn't always there. A value that doesn't fit shows its row anyway; that is only
  looked at on loading and as the options change (`misfits`), so nothing vanishes mid-edit.

`src/files.ts` is what's between it and the page: `open` (asks first), `replaceSave`, `saveEdited`, `status`, `cardOpen`, `narrow`.

### `src/ui/`: the page, in Preact

`main.tsx` only starts it: the bar's buttons, the drop area, the tab's icon, `?save=`. The title, intro and bar are HTML
in `index.html`, for search engines; `<App>` (`ui/app.tsx`: status, `form.tsx`, `toolbar.tsx`) goes in `#app` and `<Windows>`
(every `Picker`) in `#windows`, outside `main`, whose rules would reach into them. `look.ts` loads the language, translates
`index.html` and applies the look (`ui/menus.tsx` picks them). Imports run before `main.tsx`'s own code, so a module calling
`t()` at top level must import `look.ts` first, or it gets English.

- Signals redraw only the components that read them, so typing in one of 1,215 fields redraws its row. Drawing happens a microtask after an
  edit: code that needs the new page (focus after Reset, Issues) waits for it.
- `NumberBox` (`ui/number.tsx`) is every number: the browser's own limits and `setCustomValidity` (`problem(i)`), which block a
  download and word the reason in the user's language; the digits or stars; - and +. `tooltip.ts` moves a `title` off its
  element while it shows, which Preact doesn't mind, as it only writes what changed.
- Edits not yet downloaded make leaving the page or opening another file ask first. Download and Reset sit in a sticky
  `.toolbar`, with Changes (n), a window listing each edited field as loaded -> now with a per-row Reset, and Issues (n), a
  list of every `:invalid` field, asked of the page once drawn, that focuses it on click (the browser's own bubble shows
  only the first, maybe off screen).
- Short windows next to each other share a grid cell (`STACKS` in `form.tsx`: Metadata over Currency, Weapons over Armor, Headgear
  over Footwear), so the page's order stays that of `FIELDS`.
- Values set through a picker (`slot`, `picker`) have no row, unless the value is invalid, so the browser's validation can
  point at it.
- Pickers are modal `<dialog class="picker">`s sharing `Picker` (`ui/picker.tsx`: styles and closing; `showArrows` is `arrows.ts`, for `/maps`'s list too; `SearchList` for the searchable ones) (the game shows
  yellow arrows instead of scrollbars): Search locations and Search story (`ui/places.tsx`), `#equip-dialog`
  (Equipment), `#slots-dialog` (Moves, Skills, and each egg's Magic and book's Skills), `#card-dialog` (VMU, in the
  toolbar for a Dreamcast save, and opening by itself for a VMU image, which shows nothing until a save is picked there
  (`picking`; `#card-pick` reopens it): each of the game's 10 slots on the card, to edit, download as a `.VMS`, or
  (behind its Replace, or Set when empty, on a line under it after the game's hand pointing up, `.card-into`, one slot's at a time) to replace or fill from the Saves window or a file (an empty slot gets a new file, under the source's header if it's a
  Dreamcast save, else under the card's first Grandia save's, for the icon); the card then reopens at it (after File or Example save, whose Saves window opens over it, the window stays open, its list redrawn; a failure closes it so the reason shows), `original.replaced` keeping Download lit). Egg magic and book skills have no window: `WINDOW` in `editor.ts` puts their
  hidden rows in Eggs and Books, where each row has its picker button.
- Each window's title bar has, at the right, "Reset" (only while the window has changes; puts it back as loaded)
  and "Max!", which sets everything there to the game's limit (always `gameMax`, even with Game rules off) through
  `edit`, so the level/EXP link and change marks follow. Only fields with a `gameMax` count, so the item windows
  have none; it skips equipment, equipped skills and empty ability slots. A character's window also has "Recover" (only
  while HP, MP or SP is below full): each to its stored max plus equipped Life Up, Magic Power or Special Power
  (`fullStat`, `SKILL_BONUS`), as an inn leaves them. A character's bar puts Reset and Max! on one line, Recover under.
- "Optimise" in the Equipment window (only while something could be better, `canOptimise`) puts on the best weapon, armor, headgear and footwear the character has or owns (`editor.ts`
  `optimise`: most ATK or DEF, read off the descriptions; effects count for nothing), and in an empty accessory slot the one with the highest total, always within the game's limits. Unlike
  picking by hand, it takes what goes on out of the item count and puts back what comes off; the window's Reset leaves the counts.
- "View location" (Metadata; `ViewWindow` in `ui/places.tsx`) shows the room as edited in 3D, with where the
  player is and the items collected struck through. It is `/maps` in a frame, in the editor's language and without its list
  (`viewer.ts` `host`), which reads the save's part (`pickups.ts` `progress`) off the frame's `data-save`, so nothing of it is in an address.
- "Allow dangerous edits" (`#dangerous`, off by default) adds Search locations, Search story and X/Y/Z to Metadata, which always
  names the location and story, and unlocks "Game rules" (`#game-rules`). Area and room are only ever set together, by
  `moveTo`. Unticking it puts all six back as loaded, so what's hidden can't hold a change, and ticks and locks Game rules again.
- "Game rules" ticked means each field's `gameMax` applies (`limit()`, native `max`, and `write()` checks again). Books
  and eggs 1, level 99, HP 9999, stats 999, skill slots 6, gold 9,999,999, coins 99,999, item counts 99 always (more crashes the game when selling).
  A field whose limit is 1 becomes a checkbox over its hidden number input; an egg a met character has equipped (`eggHeld`; not
  in the item count) shows ticked and disabled, and the Equipment picker moves eggs in and out of the count. Level, EXP, Remaining EXP and Skill Slots
  move together (`LEVEL_EXP`, the disc's table; `skillSlotsFor`, one slot every 10 levels), the stats follow the level by the game's fixed gains (`levelStats`), keeping whatever
  a save has beyond them (Seeds, edits), current HP, MP and SP are read only (the window's Recover fills them), and pickers offer only what the game allows,
  their fixed slots as plain names, levels as stars stepped with - + only (no typing, `beforeinput`).
- Only the party's characters show (`partyOf`, as loaded). "Show everything" (`#show-everything`) adds the rest, and the `extra`
  (non hand-picked) items. "Hide spoilers" keeps out of those the characters not met yet, from the story as loaded (`met`;
  `save.ts` `metCharacters`, `JOINS`); only one Roan shows (neither between his goodbye and King Roan's return). Both
  re-evaluate on load and toggle, not while typing, so rows don't vanish mid-edit.
- The four options, and that the dangerous edits warning has been read, are remembered in a cookie (`options`, `main.tsx`) that lapses a week after the last visit to the editor; the looks and
  language are in `localStorage`, for good.

### Bundled saves

`save-history/` (committed) ships with the site: `scripts/bundled-saves.ts` is a Vite plugin serving
`virtual:bundled-saves`, each save as a hashed `?url` asset plus what the Saves window (top right, `#saves-dialog`)
shows about it, read at build time with `save.ts` as plain numbers so the page words them in its language. A save
that won't load fails the build. The window (`ui/saves.tsx`) is a `SearchList`; "More info" (remembered) adds each save's party
(`partyOf`, as `party-icons.png` heads), location and money (the game's digits with G, SC or MC against them,
as its Power Up menu draws money; the number as hidden text for screen readers, shown in `boring`).

What a row says is `src/saves-list.tsx` (`SaveCells`), shared by the window and `/saves`. `vite.config.ts` loads it in Node, by a
bundler that doesn't read `tsconfig.json`, hence its `@jsxImportSource` line; scripts Node runs directly can't import a `.tsx`.

`/saves` lists the same saves as plain HTML, for search engines: `saves.html` (the prose, a second Vite entry,
English only, no script) filled in by `scripts/saves-page.tsx`, whose `IMPORTANT` names the saves worth finding by number.
Its Show choice (all, the first of each area, the important ones) is radios and `:has()` in `saves-page.css`.
Its "Open in editor" links are `/?save=<file name>` (end of `main.tsx`). `public/` has `robots.txt`, `sitemap.xml` and
`_headers`, which keeps Previews out of search results and lets browsers keep the hashed `/assets/` for good.

The bar at the top (`#corner`) is on every page, in `/maps`'s side panel: links to the other pages at the left, and in
the editor the Info, Language and Look buttons at the right, its Saves link opening the Saves window instead (unless asked for a new tab).
It is written out in each `.html`, so a new page goes in all of them (but `/patch` isn't in `/maps`'s, on purpose).

### `/patch`: the PC version under Wine

`patch.html` (English only, styled by `saves-page.css`) checks the `grandia2.exe` dropped on it by SHA-256 and hands back a patched
copy, all in the browser: `src/patch.ts` has the hashes and the four bytes (`EDITS`; no DOM, `tests/patch.test.ts`), `src/patch-page.ts`
the page. It fits one build only, Steam's default branch 8485014, not the `anniversary_edition` beta. Movies go through `CResizerDMO`, which
Wine's topology loader can't connect (0xC00D36B9, a black screen for good), so the jump round it is always taken; Proton won't even
make it (0x80040111), on which the game exits, so that check is jumped too; and the exe isn't large
address aware, so wined3d runs out of its 2 GB on loading a save.
It is the resizer's output that won't connect (a `+mfplat` log of the unpatched game, CrossOver Preview 20261223): the movie (NV12, 1920x1080)
reaches it through the colour converter, but every type it offers the game's RGB32 sample grabber lacks a frame size, and setting one on it
fails (0xC00D36B4). That the missing size is why is inferred, not tried. The movies are 1080 lines there, not Proton's 1088 (below).
The large address flag alone didn't fix the loading crash on macOS (d3dmetal has no 32-bit version, so it falls back to wined3d): it also took `CX_GRAPHICS_BACKEND=dxmt`,
and whether DXMT needs the flag hasn't been tried. Both were tried on macOS with NotProton and `crossover-preview-arm64-20261223.zip`, before
the check for Proton was added; all four bytes on Ubuntu with Proton Experimental 11.0 (starts, saves load). There the 1080-line movies need
`scripts/uncrop-movies.py <game folder>` too: Proton's decoder gives 1088 lines uncropped, its converter fails and the first movie stays black. The
tests with the real exe need `dump/grandia2-8485014.exe`, the unpatched one. Never commit or host the game's files.

### `/maps`: every room in 3D

`maps.html`, its list of rooms filled in by `scripts/viewer-page.ts`; English only, like `/saves`. `src/viewer.ts` is the
page (fly camera, but the flat world maps slide and zoom as a web map; marks, list, loading), `src/room-view.ts` the WebGL 2 drawing, `src/glb.ts` reads the models and
`src/camera.ts` the camera, both with no DOM so Vitest covers them. No library. The address is the room and the view,
`#2000;x,y,z,turn,tilt`. It draws only when something changes. `src/labels.ts` places the names each frame (no
DOM; `tests/labels.test.ts` tries every room): none on another, a marker, a line or a window, each staying where it is until somewhere
much nearer is free, and left out if there's no room. An item's name has its description as a tooltip (`tooltip.ts`). `boring` doesn't apply to it.
The bag's checkbox (`#show-pickups`, off by default, only there once a save has been opened) strikes them through as View location
does, counts them by room in the list and, when ticked, goes to the save's room. `files.ts` `open` leaves the last save's `progress` in `localStorage` (`last-save`) for it.

On the dev server it follows the PC version running on the same computer (`import.meta.env.DEV`, so the built site has none of it):
`scripts/live-game.ts`, a Vite plugin, finds the game while a `/maps` page is open, starts `scripts/game-reader/game-reader.exe` (Rust,
committed; `build.sh` makes it) in the game's own Wine or Proton session, as macOS lets nothing outside read its memory, and passes on
what it reads as a `Progress` at `/__game` (server-sent events). "Follow the game" and "Turn with the game's camera" (only while following; around the player, `turnAbout`; the tilt stays the user's) then stand in for the bag's checkbox. It only reads, and
only knows two builds of `grandia2.exe`, the HD Remaster (8485014) and the `anniversary_edition` beta; the addresses are in `game-reader.rs` (`BUILDS`). The room a save would hold is the last save's, not where you are.
While following, and only then, the game's compass shows (`placeCompass`), set as the game's is, beads and all (`Progress.compass`: numbers into the room's
`compass` in `room-models.json`, null there for one it never offers; one without a room's name has the word the game shows). Its jewel is north (`north`;
44 rooms have their own), its disc shrinks as the place gets near (`discSize`; `wide` rooms from further off), and the name shows for a moment after a change.
English only, like the rest of this.
Enemies are the entries with 0x1000 set (and 3, until beaten) in the map script's list of what acts in the room (header slot at `[0x2709628]`).

`scripts/extract-models.py` writes the models, reading the game's files with `room_files.py`:
`public/room-models/*.glb.gz` (LFS, unzipped in the browser; plain glTF, so Blender opens them) and
`src/room-models.json` (exits, save point, pickups and `view`, where to start, in the game's units). A surface has
either a normal (lit) or a baked colour (`KHR_materials_unlit`; the viewer brightens it, by eye against a screenshot).
Paths lie as little as 0.05 above the ground, so heights are kept to 1/128 and the viewer's depth is plain distance
(`gl_FragDepth`): coarser, either way, and they flicker from further off. A picture's holes count only on surfaces with the
use-alpha flag, as in the game; one used both ways is stored twice. Models the script marks as not
drawn (floors only to walk on, things a scene shows) are left out.
Where two models lie exactly level, the game shows the later one: `layers` counts what's under each surface, and the viewer brings it that
much nearer. Within one model the first shows, as windows are there by day, then by evening or night.
The skies outdoors are the game's battle ones (`SKIES`, matched by eye; `public/skies/`), as it has none for places only seen from above.
The world maps (rooms 1000-1040) are only pictures in the game: `WORLD` makes each a flat model, with its places
marked by hand. Textures are matched to the models by `texture_files`; `RENUMBERED` and `BY_HAND` in `room_files.py`
are for the rooms whose archive disagrees.

### Data ripped from the game (JSON in `src/`, written by `scripts/extract-assets.py`)

Each was checked against every real save in the gitignored `saves/` (`tests/file.test.ts`, skipped in CI; saves edited
outside the game go in an `edited/` folder, which it skips):

- `items.json`: the item table (`/WINDOW/XLS_DATA.AFS` entry 7), keyed by save offset; an item's record number is its
  offset less 0xAB4, which is what equipment slots and skill-book slots store. Carries names, descriptions, menu icon
  cell (`public/ui/items.png`) and, for equipment, the who-can-equip bitmask (bit n = `CHARACTERS[n]`).
  `tests/items.test.ts` holds `FIELDS` to it.
- `magic.json` (`ABILITIES`: spells 1-40, then six move records per character from 61) and `skills.json` (`SKILLS`):
  XLS_DATA entries 4 and 6.
- `abilities.json` (`STARTING`): what a new game puts in every move, egg-spell and skill-book slot (entries 3, 2, 5).
  Play only raises levels, so within game limits each slot's ability is fixed and only its level is editable. The
  test fixture starts every block this way.
- `maps.json` (rooms on the disc; others are invalid), `room-names.json` (what the game writes as the save point name),
  `save-points.json` and `entrances.json` (where moving to a room puts the player: save point, else first door, else
  the position stays), `story.json` (the 388 story points: progress is one big-endian u16 at 0xEBC that the map scripts
  set with `09 08 00 <u16>` and test as ranges; each point with the rooms that set it and, for 144, the guide's words).
- `level-gains.json` (XLS_DATA entry 1, `TB_LVUP.BIN`): what each level adds to each character's max HP, MP, SP and six
  stats, the same every time; level 1's row is the starting stats (`levelStats` sums them).
- `LEVEL_EXP` lives in `save.ts` itself (from `/BTL/SYS.AFS`).
- `room-models.json`: from the map scripts' header slots 1 (where you come in from each room, taken as the way back to it),
  3 (which models stand where) and 19 (placed objects: item or gold, and the pickup's bit, which is `flags.json`'s; all
  375 match, but the guide puts four of The Great Rift 3's in 2). Slot 23 is the compass's targets (u16 part of the room, bead or 0 for
  never, name as text 0xD000 + n, room; at times the wrong one), slot 24's float at 16 its north.
- `flags.json` is the exception, not from the game: the guide's "Collected Items" (375 pickups) and "Bosses" (15
  fights started by walking up to the boss; the guide doesn't say which are optional), one bit each from 0x1004,
  parsed once from `dump/other_steam_save_guide.txt`. The guide numbers bits 1-8 from the high bit (bit n is
  `1 << (8 - n)`, checked against a playthrough). What's in its 23 plain "Treasure Chest"s (three items each, all of them
  given) and two amounts of gold it has wrong are from `room-models.json`, which `tests/pickups.test.ts` holds it to. It has the
  Dual Fists, the single Valmar Magna, "Approached Valmar's Tongue" and the last Valmar's Heart a byte too far: #194, #213, #215 and
  the late saves in `reference/online-saves/` say 0x10CE, 0x10CE, 0x10CF and 0x10D0.
  `scripts/diff-saves.ts` names changed bits with it, and `src/pickups.ts` matches the pickups to the game's item and room
  names for the Pickups window (Metadata's button; Hide spoilers leaves out places past the last one reached). Ticking one
  there picks it up (`editor.ts` `pickUp`, `picked`: its bit, and its items or gold within the limits); what the save was
  loaded with can't be put back. They aren't `FIELDS`, so anything that counts edits goes by `edits`, not `changed`.

Sources for offsets: Retro-Game-Save-Documentation (`dreamcast/grandia-ii`) and Cofeiini's Steam guide (a copy in
`dump/other_steam_save_guide.txt`). Known deviations from the guide: Tio's current
exp is 0x4CC (not 0x3CC), and each character's equipped skill books start at +0x4D (a byte later than it says). Open
questions about the data, and things to try in game, are in TODO.md.

### Look: `src/style.css`, `src/bitmapText.ts`, `src/boring.css`

- `reference/` holds Flycast screenshots of the game's menus and its six world maps (640x480 core frames, LFS). `scripts/compare-shots.ts`
  puts a crop of one beside the editor's counterpart at the same scale, each lifted off its background by the two-shot
  rule (the game's from a set of frames over the moving scene, dropping any brightened by RetroArch's screenshot flash, and specks under
  `SPECK` pixels;
  the editor's shot over black and over white), so only opaque parts show (`SHOTS`: frame set, crop box, how to open
  the editor's part). The aim is a closer look, not 1:1.
- The game's colours, measured from `reference/`, are variables at the top of `style.css` (`--text`, `--text-off`, `--teal`, `--navy`,
  the window fills, the selection bar): use those rather than a new hex.
- The theme is built from the game's own art in `public/ui/` (window frame, stone fill, portraits via
  `legend[data-face]`, icons). The font is 24px pixel squares: keep text sizes at multiples of 24px.
- `bitmapText.ts` draws every glyph onto a full-viewport canvas over see-through WOFF text, so the pixel font stays
  crisp at fractional device-pixel ratios. The canvas is fixed and redrawn on the main thread, so it would trail
  scrolling: while the page scrolls it hides and the WOFF text shows (`onScroll`). Consequences when touching markup
  or CSS:
  - text shadow comes from `--text-shadow` (the real `text-shadow` is off);
  - it can't draw shadow DOM, a `<select>`'s shown value or CSS `content`, so `#file` and the number inputs' `-`/`+`
    (`.spin-step`, CSS content so labels stay just the name) keep the WOFF text (`-webkit-text-fill-color: currentcolor`);
  - modal dialogs sit above the canvas and show their own text, so it skips them;
  - so does anything marked `data-own-text` (Download while edits are pending: its rainbow is a CSS animation,
    and redrawing the canvas each frame is too slow);
  - a list that scrolls inside the page must carry `data-clips-text` (the SAVES list does), or the canvas draws its
    hidden rows outside it;
  - an opaque element that overlaps other content must carry `data-covers-text` (the sticky toolbar does), or the
    canvas draws the text underneath over it.
  - whole numbers aren't font text at all: `Digits` (`ui/number.tsx`) puts the game's tall grey digits
    (`public/ui/digits.png`, cells in `ui/digit.tsx` `CELLS` order) over each spin input's see-through text, item counts as
    "x99", and move, magic and skill levels (`data-stars`) as the game's stars (`star.png`, the fifth `star-max.png`;
    0 a white -). `bitmapText.ts` skips `[data-digits]` inputs.
  - tooltips (`tooltip.ts`): any `title` shows in `#tooltip`, a game window that is a popover (top layer, so over
    the canvas and over pickers, with its own text like a dialog). Keep using `title`: while the tooltip shows, the
    title moves off the element (else the browser shows its own) and `aria-describedby` points at it instead.
- The Look menu (top-right button, a picker of radio rows; `html[data-look]`, remembered) runs from the game's look
  to the plainest: `faithful` (buttons are bare words, as the game draws them; the default), `borders` (fill and a 3px
  yellow border), `reduce-motion` (borders, nothing moving) and `boring`. Action buttons share one rule over
  `--button-fill` and `--button-border` (a see-through border when off, so nothing moves); list rows have no fill. Everything shows the
  game's green-to-blue selection bar on hover and keyboard focus: always `background: var(--selection-bar)`, never the
  gradient itself (it is `border-box`; without that it repeats into a see-through border as strips top and bottom). The background (`body::before`, a layer of its own so its drift repaints nothing) and the pickers' bobbing
  arrows run in all but `reduce-motion`, and not under `prefers-reduced-motion`.
- Under the looks, "Pixel-perfect text" (`#pixel-text`, remembered; off by default) turns `bitmapText.ts` on or off; the WOFF text shows without it.
- Phones and touch screens are the last blocks of `style.css` (and `boring.css`), so the PC layout stays as it is:
  `(max-width: 600px)`, which `files.ts` `narrow` must match, has the slim margins, the short Download, Jump to (`#jump`,
  a `<select>` of the windows showing) and rows that wrap; `(pointer: coarse)` has the finger-sized - and + (`--step`)
  and the options' tooltips as notes. Loading a save there scrolls to `#status`.
- `boring` (also `?css=boring`) disables the theme sheets, adds `boring.css` and stops the bitmap text; an inline script in `index.html` keeps a boring load hidden until then, so the theme never flashes. Any new layout
  needs a rule in both sheets.

### Tests

`tests/fixture.ts` builds saves from scratch (`vms()`, `dci()`, `emptyVmu()`) for Vitest and Playwright: late in the
story (every character but the first Roan in the party), in Carbo Village room 0x10, characters at level 1 with 12 exp remaining (so the exp
check passes) and one skill slot, ability slots as a new game. Playwright loads it outside Vite, which is why `save.ts` imports JSON
`with { type: 'json' }`.

`tests/damaged.test.ts` opens thousands of damaged saves, `.dci` files and VMU images (seeded, so a failure repeats): each
must open or be refused with a plain `Error` (any other kind counts as a crash), and pack back byte for byte unedited.

## Conventions

- Biome: single quotes, no semicolons, 120 columns, and it lints CSS. `noDescendingSpecificity` is off: `style.css`
  groups rules by what they style, not by specificity.
- A CSS `display` on an element overrides its `hidden` attribute: `#editor` is `form:not([hidden])`, and
  `fieldset label[hidden]` needs its own `display: none`, in both sheets.
- A `<select>` inside a `<label>` takes every option's text into the label's name; name it with `aria-labelledby` or
  `aria-label` outside a label instead.
- `ponytail:` comments mark deliberate shortcuts and their upgrade path.
- UI text goes through `t()` (`src/strings.ts`), keyed by its English, with `{name}` placeholders rather than
  concatenation (word order varies): `t('Loaded {file}', { file })`. `index.html` text is marked `data-t` (its content,
  inline markup included, keyed by the English with spacing collapsed); titles, placeholders and aria-labels are
  translated wherever they are. Wrap new strings the same way, and add them to `src/i18n/ui-{fr,de,ja}.ts` (hand
  written, unreviewed): `tests/strings.test.ts` finds every `t('literal')`, `data-t` and `FIELDS` name and fails on a
  missing one, or a placeholder or character (the canvas silently skips glyphs the game font lacks: Japanese has only
  the game's ~1700 kanji) a translation gets wrong. Names the game has (items, magic, skills, rooms, areas) go through
  `t()` too, from `src/i18n/<lang>.json`; numbered field names share a key (`{name} {n} Level`). The language is
  `?lang=`, else the Language menu's choice, else the browser's; changing it reloads the page. A Japanese page loads
  a second atlas and WOFF (`unicode-range`) and shows character names as text, not the drawn English ones.
- Custom domains live only in `cloudflare.config.ts` `worker.domains` (deploys replace any added in the dashboard).
  Deploying and testing saves in Flycast/RetroArch are in README_dev.md.
