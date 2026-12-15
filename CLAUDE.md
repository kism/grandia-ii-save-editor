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
  `{ group, name, offset, type: 'u8' | 'u32', max, frames? }`. The UI is generated from it, so adding a documented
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
- Offsets come from the Retro-Game-Save-Documentation repo (`dreamcast/grandia-ii`, originally for the PC/Steam saves).
  Known deviation: Tio's current exp is 0x4CC, not the documented 0x3CC (characters are 0x6C apart).
- `public/ui/` is ripped from the game disc by `scripts/extract-assets.py` (uv, run by hand, not in CI). The font is
  24px pixel squares, so keep text sizes at multiples of 24px. Portraits hang off `label[data-face]`, set in
  `main.ts` on each character's "current" exp row. The script also writes `public/favicon.png` (Ryudo's 32px save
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
- Item caps: 99 (more crashes the game when selling), always. Books and eggs also have `gameMax: 1` (regular play
  gives one of each), applied by `limit(f, gameLimits)` while the "Game limits" checkbox (`#game-limits`, on by
  default) is ticked: `main.ts` sets each input's native `max` from it and passes it to `write()`. While it's ticked,
  each book and egg shows a checkbox instead of its number input; the hidden number input stays the value read and
  written, and comes back (invalid) if a save already holds more than one.

## Conventions

- Biome: single quotes, no semicolons, 120 columns. It also lints CSS. `noDescendingSpecificity` is why the
  `#file` rule sits at the end of `style.css`.
- A CSS `display` on an element overrides its `hidden` attribute. `#editor` uses `form:not([hidden])` for that reason.
- `ponytail:` comments mark deliberate shortcuts and their upgrade path.
- Custom domains live only in `wrangler.jsonc` `routes`, because deploys replace any domain added in the dashboard.
  Deploy steps are in README_dev.md.
