# grandia-ii-save-editor

[![Lint](https://github.com/kism/grandia-ii-save-editor/actions/workflows/lint.yml/badge.svg)](https://github.com/kism/grandia-ii-save-editor/actions/workflows/lint.yml)
[![Type Check](https://github.com/kism/grandia-ii-save-editor/actions/workflows/check_types.yml/badge.svg)](https://github.com/kism/grandia-ii-save-editor/actions/workflows/check_types.yml)
[![Test](https://github.com/kism/grandia-ii-save-editor/actions/workflows/test.yml/badge.svg)](https://github.com/kism/grandia-ii-save-editor/actions/workflows/test.yml)
[![E2E](https://github.com/kism/grandia-ii-save-editor/actions/workflows/e2e.yml/badge.svg)](https://github.com/kism/grandia-ii-save-editor/actions/workflows/e2e.yml)
[![codecov](https://codecov.io/gh/kism/grandia-ii-save-editor/graph/badge.svg)](https://codecov.io/gh/kism/grandia-ii-save-editor)

Online save editor for Grandia II saves: the PC Anniversary Edition's `.VMS` files (`data\saves\GRANDIA2_000.VMS`),
and Dreamcast `.VMS`, `.dci` and whole VMU images (Flycast's `vmu_save_A1.bin`). Drop a save in, edit gold, coins,
each character's level, experience and stats, every item, Hard Mode and the save point name, then download the patched
file. Everything runs in the browser; the save never leaves your machine.

Offsets come from
[Retro-Game-Save-Documentation](https://github.com/kism/Retro-Game-Save-Documentation/tree/main/dreamcast/grandia-ii)
and live in `src/save.ts`.

**TODO:** test that edited saves load on a real Dreamcast / emulator, not only the PC version. Only the documented
bytes are patched, plus the VMS header's description and CRC, which are rewritten the way the game writes them (an
unedited download of a real save comes out byte for byte the same).

A single-page TypeScript app on Cloudflare Workers. No framework, no backend: Vite builds static assets and the
Cloudflare Vite plugin turns them into an assets-only Worker.

## Prerequisites

- Node, the version in `.nvmrc`. With [nvm](https://github.com/nvm-sh/nvm): `nvm use`
- [pnpm](https://pnpm.io/installation): `npm i -g pnpm`. The version is pinned in `packageManager` in `package.json`

## Run

```bash
nvm use
pnpm install
pnpm dev
```

See [README_dev.md](README_dev.md) for testing, building, previewing and deploying.

## Workflows

The `.github` folder has one workflow per check, so a failing badge tells you what broke:

| Workflow          | Runs                                                 |
| ----------------- | ---------------------------------------------------- |
| `lint.yml`        | Biome                                                |
| `check_types.yml` | `tsc`                                                |
| `test.yml`        | Vitest with coverage, uploaded to Codecov            |
| `e2e.yml`         | `pnpm build`, then Playwright against `vite preview` |

To get the workflow passing badges on your repo, have a look at
<https://docs.github.com/en/actions/monitoring-and-troubleshooting-workflows/adding-a-workflow-status-badge>

Or if you are not using GitHub you can check out workflow badges from your Git hosting service, or use
<https://shields.io/> which pretty much covers everything.

### Codecov

The Test workflow uploads with OIDC, so no token secret is needed. Add the repo on <https://codecov.io> to get the badge
working.
