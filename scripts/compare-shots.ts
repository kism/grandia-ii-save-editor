// Side by side: a part of a game screenshot (reference/, Flycast's 640x480 frames, where the game's font is 24px as the
// editor's is) and the editor's counterpart, at the same pixel scale and zoomed up, each lifted off its background. Not
// a 1:1 diff, the layouts differ: it's for sizes, colours, spacing and alignment, while tuning style.css.
//
//   pnpm dev                                  # live CSS: edit, rerun, look
//   node scripts/compare-shots.ts             # every comparison, into compare/<name>.png (gitignored)
//   node scripts/compare-shots.ts coins       # just these
//   ZOOM=3 BASE=http://localhost:4173 node scripts/compare-shots.ts
//
// Backgrounds go by the two-shot rule of menu-matte.py: a pixel the same in every shot is the menu's, anything else is
// the scene behind it or something see-through over it, and shows as the checkerboard. The game's side uses a set of
// frames of the same menu over the moving scene (reference/<set>-<time>.png), keeping those that agree: a frame taken
// within a second of the one before carries RetroArch's screenshot flash and notice, which brighten it all over. The
// editor's side shoots the element over a black page and over a white one. So both lose the windows' see-through
// fill and keep the frame, text, digits and icons.
//
// A comparison is an entry in SHOTS: the set of reference frames and the box to cut from them, and how to bring up the
// editor's counterpart (open returns the element to capture).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium, type Locator, type Page } from '@playwright/test'
import { vmsFiles } from './saves-dir.ts'

const BASE = process.env.BASE ?? 'http://localhost:5173'
const ZOOM = Number(process.env.ZOOM ?? 2)
const OUT = 'compare'
// PIXEL_TEXT=0: with the Look menu's "Pixel-perfect text" off (the WOFF text), into <name>-woff.png
const WOFF = process.env.PIXEL_TEXT === '0'
// Kept groups smaller than this are scene pixels that happened to match in every frame. Measured on the reference sets:
// specks are mostly 1-3 pixels, the smallest real parts (a full stop, an apostrophe, bits of the window's edge that
// repeat in both columns of the item list) 4 or more
const SPECK = 4

// The newest save of the playthrough in save-history/, so the windows hold real values
const SAVE = `save-history/${vmsFiles('save-history').at(-1)}`

// Every frame of a set, oldest first: "main-menu" is reference/Grandia II (USA)-main-menu-<date>-<time>.png
const frames = (set: string) =>
  readdirSync('reference')
    .filter(
      (f) =>
        f.startsWith(`Grandia II (USA)-${set}-`) &&
        /^\d{6}-\d{6}\.png$/.test(f.slice(`Grandia II (USA)-${set}-`.length)),
    )
    .sort()
    .map((f) => `reference/${f}`)

const loadSave = async (page: Page) => {
  await page.locator('#file').setInputFiles(SAVE)
  await page.locator('#editor').waitFor()
}
const editorWindow = (page: Page, group: string) => page.locator(`fieldset[data-group="${group}"]`)

type Shot = {
  set: string
  crop: readonly [x: number, y: number, w: number, h: number]
  open: (page: Page) => Promise<Locator>
}
const COINS = { set: 'main-menu', crop: [354, 276, 270, 100] } as const
const SHOTS: Record<string, Shot> = {
  coins: {
    ...COINS,
    open: async (page) => {
      await loadSave(page)
      return editorWindow(page, 'Currency')
    },
  },
  // The same coins against the Saves window's More info line
  'saves-money': {
    ...COINS,
    open: async (page) => {
      await page.getByRole('button', { name: 'Saves', exact: true }).click()
      await page.getByLabel('More info').check()
      return page.locator('#saves-list .saves-more').first()
    },
  },
  items: {
    set: 'items-menu',
    crop: [28, 84, 584, 292],
    open: async (page) => {
      await loadSave(page)
      return editorWindow(page, 'Consumables')
    },
  },
  status: {
    set: 'status-menu',
    crop: [18, 108, 294, 242],
    open: async (page) => {
      await loadSave(page)
      return editorWindow(page, 'Ryudo')
    },
  },
}

// The element over a black page, then over a white one (the drifting background and a dialog's dimmed backdrop off,
// and a dialog's opaque fill in the same colour, so it drops out as the see-through windows' does)
async function overBlackAndWhite(page: Page, target: Locator): Promise<Buffer[]> {
  const style = await page.addStyleTag({ content: '/* compare-shots */' })
  const shots: Buffer[] = []
  for (const colour of ['#000', '#fff']) {
    await style.evaluate((el, colour) => {
      el.textContent = `html, body { background: ${colour} !important; animation: none !important }
        body::before { display: none !important }
        dialog::backdrop { background: transparent !important }
        dialog { background: ${colour} padding-box !important }`
    }, colour)
    await page.waitForTimeout(100)
    shots.push(await target.screenshot())
  }
  return shots
}

// Onto one canvas in the browser (no image library needed): each side's shots cut to their box and lifted off their
// background (the two-shot rule), then drawn over a checkerboard, scaled by ZOOM with no smoothing, captioned
async function compose(page: Page, shot: Shot, editor: Buffer[]): Promise<Buffer> {
  const refs = frames(shot.set)
  if (!refs.length) throw new Error(`no reference/ frames for ${shot.set}`)
  const url = (png: Buffer) => `data:image/png;base64,${png.toString('base64')}`
  const data = await page.evaluate(
    async ({ refs, refNames, editor, crop, zoom, set, SPECK }) => {
      const image = async (src: string) => {
        const i = new Image()
        i.src = src
        await i.decode()
        return i
      }
      const pixels = (i: HTMLImageElement, [x, y, w, h]: readonly number[]) => {
        const g = new OffscreenCanvas(w, h).getContext('2d') as OffscreenCanvasRenderingContext2D
        g.drawImage(i, x, y, w, h, 0, 0, w, h)
        return g.getImageData(0, 0, w, h)
      }
      const same = (a: ImageData, b: ImageData, i: number) =>
        a.data[i] === b.data[i] && a.data[i + 1] === b.data[i + 1] && a.data[i + 2] === b.data[i + 2]
      const agreement = (a: ImageData, b: ImageData) => {
        let n = 0
        for (let i = 0; i < a.data.length; i += 4) if (same(a, b, i)) n++
        return n / (a.data.length / 4)
      }
      // The first shot's colour where every shot agrees, see-through elsewhere
      // Clears every 8-connected group of kept pixels smaller than min: the scene's stray matches (specks)
      const despeckle = (img: ImageData, min: number) => {
        const { width, height, data } = img
        const seen = new Uint8Array(width * height)
        for (let start = 0; start < seen.length; start++) {
          if (seen[start] || !data[start * 4 + 3]) continue
          const group = [start]
          seen[start] = 1
          for (let k = 0; k < group.length; k++) {
            const [x, y] = [group[k] % width, Math.floor(group[k] / width)]
            for (let dy = -1; dy <= 1; dy++)
              for (let dx = -1; dx <= 1; dx++) {
                const [nx, ny] = [x + dx, y + dy]
                const n = ny * width + nx
                if (nx < 0 || ny < 0 || nx >= width || ny >= height || seen[n] || !data[n * 4 + 3]) continue
                seen[n] = 1
                group.push(n)
              }
          }
          if (group.length < min) for (const i of group) data[i * 4 + 3] = 0
        }
        return img
      }
      const matte = (shots: ImageData[]) => {
        const out = new ImageData(new Uint8ClampedArray(shots[0].data), shots[0].width, shots[0].height)
        for (let i = 0; i < out.data.length; i += 4) if (!shots.every((s) => same(shots[0], s, i))) out.data[i + 3] = 0
        return out
      }

      // The game: the frames that agree with the most others. Agreeing frames share a third or more of their pixels;
      // one brightened by RetroArch's flash shares next to none
      const game = await Promise.all(refs.map(async (r) => pixels(await image(r), crop)))
      const partners = game.map((a, i) => game.map((_, j) => j).filter((j) => j !== i && agreement(a, game[j]) > 0.1))
      const best = partners.reduce((b, p, i) => (p.length > partners[b].length ? i : b), 0)
      const used = [best, ...partners[best]].sort((a, b) => a - b)
      const gameMatte = used.length > 1 ? despeckle(matte(used.map((i) => game[i])), SPECK) : game[best]

      const [black, white] = await Promise.all(editor.map(image))
      const editorMatte = matte([
        pixels(black, [0, 0, black.width, black.height]),
        pixels(white, [0, 0, white.width, white.height]),
      ])

      const gap = 16
      const caption = 40
      const [w, h] = [gameMatte.width, gameMatte.height]
      const [ew, eh] = [editorMatte.width, editorMatte.height]
      const canvas = document.createElement('canvas')
      canvas.width = (w + ew) * zoom + gap * 3
      canvas.height = Math.max(h, eh) * zoom + caption + gap * 2
      const g = canvas.getContext('2d') as CanvasRenderingContext2D
      g.fillStyle = '#fff'
      g.fillRect(0, 0, canvas.width, canvas.height)
      g.fillStyle = '#000'
      g.font = '14px sans-serif'
      g.fillText(`game: ${set} (${crop.join(', ')})`, gap, gap + 10)
      g.fillText(
        used.length > 1
          ? `frames ${used.map((i) => refNames[i]).join(', ')}; specks under ${SPECK} px dropped`
          : `one frame, ${refNames[best]}: not lifted off`,
        gap,
        gap + 28,
      )
      g.fillText(`editor: ${ew}x${eh}, over black and white`, gap * 2 + w * zoom, gap + 10)
      const panel = (img: ImageData, left: number) => {
        const top = gap + caption
        // An 8px checkerboard where the background was
        for (let y = 0; y < img.height * zoom; y += 8)
          for (let x = 0; x < img.width * zoom; x += 8) {
            g.fillStyle = (x + y) % 16 ? '#9a9a9a' : '#7a7a7a'
            g.fillRect(left + x, top + y, Math.min(8, img.width * zoom - x), Math.min(8, img.height * zoom - y))
          }
        const c = new OffscreenCanvas(img.width, img.height)
        ;(c.getContext('2d') as OffscreenCanvasRenderingContext2D).putImageData(img, 0, 0)
        g.imageSmoothingEnabled = false
        g.drawImage(c, left, top, img.width * zoom, img.height * zoom)
      }
      panel(gameMatte, gap)
      panel(editorMatte, gap * 2 + w * zoom)
      return canvas.toDataURL('image/png')
    },
    {
      refs: refs.map((r) => url(readFileSync(r))),
      refNames: refs.map((r) => r.slice(-17, -4)),
      editor: editor.map(url),
      crop: shot.crop,
      zoom: ZOOM,
      set: shot.set,
      SPECK,
    },
  )
  return Buffer.from(data.split(',')[1], 'base64')
}

if (import.meta.main) {
  const names = process.argv.slice(2)
  const unknown = names.filter((n) => !(n in SHOTS))
  if (unknown.length) {
    console.error(`unknown: ${unknown.join(', ')}; there are ${Object.keys(SHOTS).join(', ')}`)
    process.exit(1)
  }
  mkdirSync(OUT, { recursive: true })
  const browser = await chromium.launch()
  try {
    // One CSS pixel a screen pixel, as the game's 640x480 frames are
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 })
    await context.addInitScript((on) => localStorage.setItem('pixel-text', on), WOFF ? '0' : '1')
    for (const name of names.length ? names : Object.keys(SHOTS)) {
      const page = await context.newPage()
      await page.goto(BASE)
      const target = await SHOTS[name].open(page)
      // Mid-screen, clear of the sticky toolbar
      await target.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      // Nothing hovered, every font in, and the bitmap text redrawn after the scroll
      await page.mouse.move(0, 0)
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(300)
      const png = await compose(page, SHOTS[name], await overBlackAndWhite(page, target))
      const file = `${OUT}/${name}${WOFF ? '-woff' : ''}.png`
      writeFileSync(file, png)
      console.log(file)
      await page.close()
    }
  } finally {
    await browser.close()
  }
}
