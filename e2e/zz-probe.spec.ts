import { readdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'
const files = ['saves/GRANDIA2_012.VMS', 'saves/grandia-ii.606.dci', 'saves/grandia-ii.1407.dci', 'saves/Grandia II (USA)/GRANDIA2.VMS', 'saves/Grandia II (USA)/vmu_save_A1.bin', 'saves/Grandia II (USA)(1)/GRANDIA2.VMS']
test('probe', async ({ page }) => {
  await page.goto('/')
  const loc = page.locator('fieldset[data-group="Location"]')
  console.log('before load: form hidden', await page.locator('#editor').isHidden(), 'location hidden', await loc.evaluate((e: HTMLElement) => e.hidden))
  for (const f of files) {
    await page.locator('#file').setInputFiles(f)
    await page.waitForTimeout(200)
    const r = await loc.evaluate((e: HTMLElement) => ({ hidden: e.hidden, display: getComputedStyle(e).display, invalid: [...e.querySelectorAll(':invalid')].map((i) => (i as HTMLInputElement).id) }))
    console.log(f, JSON.stringify(r))
  }
  await page.goto('/?css=boring')
  await page.locator('#file').setInputFiles(files[0])
  console.log('boring', await loc.evaluate((e: HTMLElement) => getComputedStyle(e).display))
})
