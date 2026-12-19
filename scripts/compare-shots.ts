// Side by side: a part of a game screenshot (reference/, Flycast's own 640x480 frames, where the game's font is 24px as
// the editor's is) and the editor's counterpart, at the same pixel scale and zoomed up. Not a 1:1 diff, the layouts
// differ: it's for sizes, colours, spacing and alignment, while tuning style.css.
//
//   pnpm dev                                  # live CSS: edit, rerun, look
//   node scripts/compare-shots.ts             # every comparison, into compare/<name>.png (gitignored)
//   node scripts/compare-shots.ts coins       # just these
//   ZOOM=3 BASE=http://localhost:4173 node scripts/compare-shots.ts
//
// A comparison is an entry in SHOTS: the reference file and the box to cut from it, and how to bring up the editor's
// counterpart (open returns the element to capture).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium, type Locator, type Page } from '@playwright/test'

const BASE = process.env.BASE ?? 'http://localhost:5173'
const ZOOM = Number(process.env.ZOOM ?? 2)
const OUT = 'compare'

// The newest save of the playthrough in save-history/, so the windows hold real values
const SAVE = `save-history/${readdirSync('save-history').sort().at(-1)}`
const reference = (name: string) => `reference/Grandia II (USA)-${name}.png`

const loadSave = async (page: Page) => {
  await page.locator('#file').setInputFiles(SAVE)
  await page.locator('#editor').waitFor()
}
const editorWindow = (page: Page, group: string) => page.locator(`fieldset[data-group="${group}"]`)

type Shot = {
  reference: string
  crop: readonly [x: number, y: number, w: number, h: number]
  open: (page: Page) => Promise<Locator>
}
const COINS = { reference: reference('upgrade-magic-1-261219-085502'), crop: [18, 276, 270, 100] } as const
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
    reference: reference('items-menu-261219-084141'),
    crop: [28, 84, 584, 146],
    open: async (page) => {
      await loadSave(page)
      return editorWindow(page, 'Consumables')
    },
  },
  status: {
    reference: reference('status-menu-261219-084526'),
    crop: [18, 108, 294, 242],
    open: async (page) => {
      await loadSave(page)
      return editorWindow(page, 'Ryudo')
    },
  },
}

// Both images onto one canvas in the browser (no image library needed): the reference crop, then the editor's, each
// scaled by ZOOM with no smoothing, captioned
async function compose(page: Page, shot: Shot, web: Buffer): Promise<Buffer> {
  const data = await page.evaluate(
    async ({ ref, web, crop, zoom, refName }) => {
      const img = async (src: string) => {
        const i = new Image()
        i.src = src
        await i.decode()
        return i
      }
      const [a, b] = await Promise.all([img(ref), img(web)])
      const [x, y, w, h] = crop
      const gap = 16
      const caption = 24
      const canvas = document.createElement('canvas')
      canvas.width = (w + b.width) * zoom + gap * 3
      canvas.height = Math.max(h, b.height) * zoom + caption + gap * 2
      const g = canvas.getContext('2d') as CanvasRenderingContext2D
      g.fillStyle = '#fff'
      g.fillRect(0, 0, canvas.width, canvas.height)
      g.imageSmoothingEnabled = false
      g.fillStyle = '#000'
      g.font = '14px sans-serif'
      g.fillText(`game: ${refName} (${crop.join(', ')})`, gap, gap + 10)
      g.fillText(`editor: ${b.width}x${b.height}`, gap * 2 + w * zoom, gap + 10)
      g.drawImage(a, x, y, w, h, gap, gap + caption, w * zoom, h * zoom)
      g.drawImage(b, gap * 2 + w * zoom, gap + caption, b.width * zoom, b.height * zoom)
      return canvas.toDataURL('image/png')
    },
    {
      ref: `data:image/png;base64,${readFileSync(shot.reference).toString('base64')}`,
      web: `data:image/png;base64,${web.toString('base64')}`,
      crop: shot.crop,
      zoom: ZOOM,
      refName: shot.reference.replace(/^reference\/Grandia II \(USA\)-/, ''),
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
    for (const name of names.length ? names : Object.keys(SHOTS)) {
      const page = await context.newPage()
      await page.goto(BASE)
      const target = await SHOTS[name].open(page)
      await target.scrollIntoViewIfNeeded()
      // Nothing hovered, every font in, and the bitmap text redrawn after the scroll
      await page.mouse.move(0, 0)
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(300)
      const png = await compose(page, SHOTS[name], await target.screenshot())
      writeFileSync(`${OUT}/${name}.png`, png)
      console.log(`${OUT}/${name}.png`)
      await page.close()
    }
  } finally {
    await browser.close()
  }
}
