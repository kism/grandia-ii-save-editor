import { test } from '@playwright/test'
import { vms } from '../tests/fixture.ts'

const out = '/tmp/claude-1089/s/058915770664/scratchpad/shots'
test('shots', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.goto('/')
  await page.locator('#file').setInputFiles({ name: 'G.VMS', mimeType: 'application/octet-stream', buffer: Buffer.from(vms()) })
  const max = page.locator('fieldset[data-group="Currency"]').getByRole('button', { name: /Max/ })
  await max.hover()
  await page.waitForTimeout(200)
  const b = await max.boundingBox()
  if (b) await page.screenshot({ path: `${out}/11-btn.png`, clip: { x: b.x - 10, y: b.y - 10, width: 200, height: b.height + 20 }, scale: 'device' })
})
