# grandia-ii-save-editor

[![Lint](https://github.com/kism/grandia-ii-save-editor/actions/workflows/lint.yml/badge.svg)](https://github.com/kism/grandia-ii-save-editor/actions/workflows/lint.yml)
[![Type Check](https://github.com/kism/grandia-ii-save-editor/actions/workflows/check_types.yml/badge.svg)](https://github.com/kism/grandia-ii-save-editor/actions/workflows/check_types.yml)
[![Test](https://github.com/kism/grandia-ii-save-editor/actions/workflows/test.yml/badge.svg)](https://github.com/kism/grandia-ii-save-editor/actions/workflows/test.yml)
[![E2E](https://github.com/kism/grandia-ii-save-editor/actions/workflows/e2e.yml/badge.svg)](https://github.com/kism/grandia-ii-save-editor/actions/workflows/e2e.yml)
[![codecov](https://codecov.io/gh/kism/grandia-ii-save-editor/graph/badge.svg)](https://codecov.io/gh/kism/grandia-ii-save-editor)

A browser-only save editor for Grandia II, PC Anniversary Edition and Dreamcast: <https://grandia-ii-save-editor.autist.network>

## Features

- Opens PC `.VMS` saves, Dreamcast `.VMS` and `.dci` files, and whole VMU images like Flycast's `vmu_save_A1.bin`.
- The save never leaves your browser, and Download hands back the edited file in the same format it came in.
- Edits gold, coins, Hard Mode, the save point name, and every item count.
- Edits each character's level, EXP, HP, MP, SP, stats, equipment, moves, magic and skills.
- Edits each Mana Egg's magic and each skill book's skills.
- Game rules (on by default) hold every value to what the game itself allows.
- Allow dangerous edits unlocks moving to any room and setting the story progress.
- Hide spoilers hides the characters you haven't met yet.
- Changes and Issues list every edited and every invalid field, each with its own Reset.
- Max! fills a whole window to the game's limits.
- The look is built from the game's own window art, font and icons, with plainer looks in the Look menu.
- The editor is in English, French, German and Japanese.
- An unedited download is byte for byte identical to the save it came from.

## How it was made

- Save offsets came from [Retro-Game-Save-Documentation](https://github.com/kism/Retro-Game-Save-Documentation/tree/main/dreamcast/grandia-ii) and Cofeiini's Steam guide "Dissecting Grandia 2 save data for editing".
- `scripts/extract-assets.py` rips the item, magic, skill and starting-ability tables, the window art, the icons and the font from the Dreamcast disc.
- The same script reads the PC version's map scripts for room names, save points, entrances and the 388 story points.
- It also takes each language's item, magic, skill, room and area names from the PC version's text files.
- Every ripped table is checked against real saves from a Dreamcast memory card, a 2015 PC playthrough and a new Anniversary Edition playthrough.
- `scripts/watch-save.ts` copies every version of a save during play so each change can be traced to what happened in game.
- Edited saves are tested by loading them in the PC version, and loading them on a Dreamcast or emulator is still to do.
- The editor was written with Claude Opus 5.5.

## Development

- Install Node from `.nvmrc` and pnpm, then run `pnpm install` and `pnpm dev` for the Vite dev server.
- `SAVES=<dir> pnpm dev` lists a folder's saves and writes edits back to them, keeping each old file as a `.bak`.
- `scripts/run-ci-local.sh` runs lint, typecheck, unit tests, the build and the Playwright tests in order.
- [README_dev.md](README_dev.md) has every command, the asset rip and testing in Flycast.

## Deployment

- `pnpm build` makes an assets-only Cloudflare Worker in `dist/`, with no backend.
- Cloudflare builds the repository on each push and runs `pnpm wrangler deploy` for production.
- Other branches get a preview through `pnpm wrangler versions upload`.
- The custom domains live only in `wrangler.jsonc` `routes`, because a deploy replaces any added in the dashboard.
