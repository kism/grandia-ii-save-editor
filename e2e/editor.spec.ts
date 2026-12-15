import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test('loads a save, edits gold, downloads the patched file', async ({ page }) => {
  await page.goto('/')
  const save = Buffer.alloc(0x1000)
  save.writeUInt32LE(68, 0x2c0)
  save.write('Garlyle Base', 0x294, 'ascii')
  await page
    .locator('#file')
    .setInputFiles({ name: 'GRANDIA2_000.VMS', mimeType: 'application/octet-stream', buffer: save })

  const gold = page.getByLabel('Gold', { exact: true })
  await expect(gold).toHaveValue('68')
  await expect(page.locator('#name')).toHaveValue('Garlyle Base')
  const button = page.getByRole('button', { name: 'Download edited save' })
  await expect(button).not.toHaveClass(/changed/)
  await gold.fill('100000')
  await expect(button).toHaveClass(/changed/)
  await gold.fill('68')
  await expect(button).not.toHaveClass(/changed/)
  await gold.fill('100000')

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download edited save' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('GRANDIA2_000.VMS')
  const out = await readFile(await file.path())
  expect(out.length).toBe(save.length)
  expect(out.readUInt32LE(0x2c0)).toBe(100000)
})

test('rejects a file that is too small', async ({ page }) => {
  await page.goto('/')
  await page
    .locator('#file')
    .setInputFiles({ name: 'x.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(10) })
  await expect(page.locator('#status')).toContainText('Too small')
  await expect(page.locator('#editor')).toBeHidden()
})

test('opens a .dci and downloads it as a .dci', async ({ page }) => {
  await page.goto('/')
  const vms = Buffer.alloc(0x1000)
  vms.writeUInt32LE(331, 0x2c0)
  const header = Buffer.alloc(32, 7)
  // .dci body has each 4-byte word reversed, so a little endian u32 reads as big endian
  const dci = Buffer.concat([header, Buffer.from(vms).swap32()])
  await page
    .locator('#file')
    .setInputFiles({ name: 'grandia-ii.606.dci', mimeType: 'application/octet-stream', buffer: dci })

  const gold = page.getByLabel('Gold', { exact: true })
  await expect(gold).toHaveValue('331')
  await gold.fill('5000')

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download edited save' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('grandia-ii.606.dci')
  const out = await readFile(await file.path())
  expect(out.subarray(0, 32)).toEqual(header)
  expect(out.subarray(32).swap32().readUInt32LE(0x2c0)).toBe(5000)
})

test('bitmap text is on by default: text drawn on a canvas over see-through real text', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('html')).toHaveClass(/bitmap-text/)
  await expect(page.locator('canvas#bitmap-text')).toBeAttached()
  // The real heading text is still there for selection and screen readers, just not painted
  await expect(page.locator('h1')).toHaveCSS('-webkit-text-fill-color', 'rgba(0, 0, 0, 0)')
})

test('the top-right button swaps to the boring stylesheet and back, kept in the URL', async ({ page }) => {
  await page.goto('/')
  const h1 = page.locator('h1')
  await expect(h1).toHaveCSS('font-family', /Grandia/)
  await page.getByRole('button', { name: 'Switch to boring CSS' }).click()
  await expect(h1).not.toHaveCSS('font-family', /Grandia/)
  await expect(page.locator('html')).not.toHaveClass(/bitmap-text/)
  await expect(page.locator('canvas#bitmap-text')).not.toBeAttached()
  await expect(page).toHaveURL(/[?&]css=boring/)
  await page.getByRole('button', { name: 'Switch back to fun CSS' }).click()
  await expect(h1).toHaveCSS('font-family', /Grandia/)
  await expect(page.locator('html')).toHaveClass(/bitmap-text/)
  await expect(page).not.toHaveURL(/css=/)
  // The URL starts it boring too
  await page.goto('/?css=boring')
  await expect(page.getByRole('button', { name: 'Switch back to fun CSS' })).toHaveAttribute('aria-pressed', 'true')
  await expect(h1).not.toHaveCSS('font-family', /Grandia/)
  await expect(page.locator('canvas#bitmap-text')).not.toBeAttached()
})
