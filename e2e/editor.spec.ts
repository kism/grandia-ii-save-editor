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
