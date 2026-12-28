# grandia-ii-save-editor: development

## Setup

```bash
nvm use
pnpm install
```

pnpm only runs dependency install scripts that are approved in `pnpm-workspace.yaml` (`allowBuilds`). If a new
dependency needs one, `pnpm install` stops and names it, then approve it with `pnpm approve-builds <package>`.

## Commands

```bash
pnpm dev                     # vite dev server
SAVES=<dir> pnpm dev         # the same, listing that folder's saves (below)
pnpm lint                    # biome check (pnpm format to fix)
pnpm typecheck               # tsc
pnpm test                    # vitest run, unit tests in tests/
pnpm test -t 'gold'         # a single test by name
pnpm coverage                # vitest with coverage, lcov in coverage/
pnpm build                   # scripts/build.sh: tsc, then vite build into .cloudflare/output/
pnpm preview                 # serve the build in workerd, as it would run deployed
pnpm e2e                     # playwright, against pnpm preview (build first)
```

`uv run scripts/extract-assets.py "dump/Grandia II (USA)"` regenerates, from a bin/cue dump of the US Dreamcast disc,
`public/ui/` (window frame, stone fill, portraits, icons, `grandia.woff2`), the favicons (`public/favicon.png`,
`public/icon-512.png`), the item table (`src/items.json`), the list of maps (`src/maps.json`), magic and moves
(`src/magic.json`), skills (`src/skills.json`) and every ability slot as a new game has it (`src/abilities.json`), what each level adds to stats (`src/level-gains.json`). Pass
the PC version's install folder as a second argument to also write, from its map scripts, the room names
(`src/room-names.json`), save points (`src/save-points.json`), entrances (`src/entrances.json`) and story points
(`src/story.json`); only `data/afs/map` is needed from it. That art belongs to the game's publishers.
It also rewrites `public/ui/Grandia24.json` unformatted and `grandia.woff2` with a new timestamp: run `pnpm format`,
and keep those two from git if the font didn't change.
Add `--all OUT_DIR` to dump every `/WINDOW` texture as PNG when picking new ones.

`uv run scripts/extract-models.py "<PC install>"` (about two minutes) makes
the /maps page's 3D models from the PC version's files: `public/room-models/` (95 MB, LFS), `public/skies/` and `src/room-models.json`. That art is the
publishers' too.

`scripts/run-ci-local.sh` runs everything the workflows do, in order, and formats while it's at it.

Vite doesn't typecheck, so `pnpm build` runs `tsc` first.

### Tests

- **Vitest** runs `tests/**/*.test.ts` in Node. Keep logic in plain functions that don't touch the DOM so it can be
  tested here. The Cloudflare plugin is off under Vitest (see `vite.config.ts`).
- **Playwright** runs `e2e/*.spec.ts` in Chromium against `pnpm preview` on port 4173. It starts the preview server
  itself, or reuses one that's already running. It serves the last build, so run `pnpm build` after changes.
  The first time, install the browser with `pnpm exec playwright install chromium`.

### Build-time values

`vite.config.ts` sets `VITE_SOURCE` to `<repo> @ v<version> (<sha>)` for every build, which ends up in an HTML
comment at the top of the page. `.env.development` is the fallback for `pnpm dev`.

## Deploying

Link the repo in the Cloudflare dashboard (Workers & Pages → Create → Import a repository) with:

- Build command: `pnpm run build`
- Deploy command: `pnpm cf deploy --prebuilt`
- Non-production branch deploy command: `pnpm cf previews deploy`

The Worker is configured in `cloudflare.config.ts` (the `cf` CLI's, from `cf migrate`; there is no Wrangler). `pnpm
build` writes the Worker to `.cloudflare/output/v1/`, and `--prebuilt` deploys that as built. `cf previews deploy`
builds again itself, as a preview, named after the branch. To check what would be uploaded without deploying:

```bash
pnpm build && pnpm cf deploy --prebuilt --dry-run
```

`pnpm run deploy` builds and deploys production from your own machine (`pnpm cf auth login` first).

Production is served at <https://grandia-ii.autist.network>. Non-production branches get a Preview at
`<branch>.grandia-ii-save-editor-preview.autist.network`, plus a per-version link at
`<version>-grandia-ii.<subdomain>.workers.dev`.

### Custom domain

The domains are `worker.domains` in `cloudflare.config.ts`. Deploys replace every custom domain on the Worker with
that list, so add domains there, not in the dashboard.

## Editing a folder of saves in place

`SAVES=<dir> pnpm dev` (for the PC version, `SAVES="…/Grandia II Anniversary Edition/data/saves" pnpm dev`) lists
the folder's `.VMS`, `.dci` and VMU images under the drop box, each with its save point name. Click one to open it;
the Download button becomes "Save to the SAVES folder" and writes the edit back into that file. Every save first copies
what the file held to `<name>.<local time>.bak` (`GRANDIA2_000.VMS.2026-12-15T17-32-05.bak`), so each version is
kept. This is the dev server only (`scripts/saves-dir.ts`): the build and the deployed site don't have it.

## Following the running game on the Maps page

With the PC version running on the same computer, `pnpm dev` and open `/maps`: "Follow the game" appears within a few seconds. Ticked, the
page goes where the player goes. Unticked, or once you choose a room yourself, it only marks where they are. Items are struck through
as they're picked up. "Turn with the game's camera" keeps the view facing the way the game does; drag up or down to tilt it.
The red diamonds are the room's enemies. The dev server's terminal says "Following the game on /maps", or why it can't.

It works by running `scripts/game-reader/game-reader.exe` inside the game's Wine session; it only reads. You don't need Rust: the
built program is in the repository. Only changing `game-reader.rs` takes Rust: run `scripts/game-reader/build.sh` after (it says
what it needs), and commit the new `.exe` with it.

Tried on macOS with CrossOver's Wine under Steam. Proton on Linux is written but not tried yet. If it can't follow there, these say
whether it finds the game, and which Wine it would use:

```bash
pid=$(pgrep -fi '^[a-z]:.*grandia2\.exe' | head -1); echo "$pid"
readlink "/proc/$pid/exe"
tr '\0' '\n' < "/proc/$pid/environ" | grep -E '^WINE'
```

## Recording save changes during a playthrough

From the repository root, run `node scripts/watch-save.ts <active-save-path>`. It watches that file and writes each
changed version, after its contents stay stable for one second, to `save-history/` with a filename like
`GRANDIA2_002_000010_Carbo-Inn-10_<timestamp>.VMS`. It keeps the original filename, in-game save-point name, and a
zero-padded sequence number. The starting save is only used as a baseline; it is not copied. Stop the watcher with
Ctrl-C.

## Testing saves in Flycast (RetroArch)

Flycast keeps the whole VMU as one 128 KB image. The editor opens and downloads that image directly, so you can drop
it in, download, and copy it back. Opening one shows its VMU window (also the VMU button in the toolbar): the game's 10
save slots on the card (`GRANDIA2_000` is slot 1, `GRANDIA2_009` slot 10), each to edit, or to replace or fill with an
example save or any file (a PC save, or an editor download). A replacement keeps that save's Dreamcast header and icon
and takes the other's game data; an empty slot gets a new file, written as the game would, while the card has 9 free
blocks. With several VMU images
(the shared one and per-game ones), `SAVES="$HOME/Library/Application Support/RetroArch/system/dc" pnpm dev` lists
that folder's, and saving writes back into the one you chose. `scripts/vmu.ts` does the same from
the command line. Either way it only replaces a file that is already on the VMU, at the same size, so make a real save
in the emulator first.

1. In RetroArch, load the Flycast core and the Grandia II disc. Save at a save point, then close the content.
2. Find the VMU image: `find ~/Library/Application\ Support/RetroArch -name '*A1.bin'`
   (`system/dc/vmu_save_A1.bin` is shared; with Per-Game VMUs on it is under `saves/`).
3. `node scripts/vmu.ts list <vmu.bin>` to see the file names, then
   `node scripts/vmu.ts extract <vmu.bin> <NAME> save.VMS`.
4. Open `save.VMS` (or the whole `<vmu.bin>`) in `pnpm dev`, change something easy to spot (gold), and download it.
5. `node scripts/vmu.ts replace <vmu.bin> <NAME> <edited.VMS>` (the old image is kept as `<vmu.bin>.<local time>.bak`), then load
   the save in the game.
