import { createHash } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { PATCHED, SIZE } from '../src/patch.ts'
import { CHARACTERS, crc } from '../src/save.ts'
import { importDci } from '../src/vmu.ts'
import { dci, emptyVmu, vms } from '../tests/fixture.ts'

const GAME_EXE = 'dump/grandia2-8485014.exe'

// Ticking "Allow dangerous edits" opens its warning; OK closes it
const allowDangerous = async (page: Page) => {
  await page.getByLabel(/Allow dangerous edits/).check()
  await page.getByRole('dialog', { name: 'Dangerous edits' }).getByRole('button', { name: 'OK', exact: true }).click()
}
// and then unticking "Game rules" lifts the game's limits
const liftRules = async (page: Page) => {
  await allowDangerous(page)
  await page.getByLabel('Game rules').uncheck()
}

// With game limits a level isn't typed into, only stepped with its - and +: up to n
const stepUpTo = async (level: Locator, n: number) => {
  while (Number(await level.inputValue()) < n) await level.locator('..').locator('.spin-step.up').click()
}

const upload = (name: string, buffer: Uint8Array) => ({
  name,
  mimeType: 'application/octet-stream',
  buffer: Buffer.from(buffer),
})

// Opens a save, given whole or as an edit to the fixture's, going to the editor first in a test that hasn't been anywhere
const openSave = async (page: Page, save: Uint8Array | ((v: DataView) => void) = vms(), name = 'G.VMS') => {
  if (page.url() === 'about:blank') await page.goto('/')
  await page.locator('#file').setInputFiles(upload(name, typeof save === 'function' ? vms(save) : save))
}

test('a file chosen before the script has loaded still opens', async ({ page }) => {
  let release = () => {}
  const chosen = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/assets/index-*.js', async (route) => {
    await chosen
    await route.continue()
  })
  await page.goto('/', { waitUntil: 'commit' })
  await page.locator('#file').setInputFiles(upload('EARLY.VMS', vms()))
  release()
  await expect(page.locator('#status')).toHaveText(/^Loaded EARLY\.VMS/)
})

test('loads a save, edits gold, downloads the patched file', async ({ page }) => {
  const save = vms((v) => {
    v.setUint32(0x2c0, 68, true)
    v.setUint32(0x290, 2901870, true)
    new Uint8Array(v.buffer).set(new TextEncoder().encode('Garlyle Base\0'), 0x294)
  })
  await openSave(page, save, 'GRANDIA2_000.VMS')
  await expect(page.locator('#status')).toHaveText(
    'Loaded GRANDIA2_000.VMS. Keep a copy of the original: the download has the same name',
  )
  await expect(page.getByText('Play Time (26:52:09)')).toBeVisible()
  // The fixture's story progress, 0x9A4C: a point set in New Valmar that the guide doesn't describe
  await expect(page.locator('#story')).toHaveText(/^A scene at .+ \(9A4C\)$/)

  const gold = page.getByRole('spinbutton', { name: 'Gold', exact: true })
  await expect(gold).toHaveValue('68')
  await expect(page.locator('#name')).toHaveValue('Garlyle Base')
  const button = page.getByRole('button', { name: 'Download edited save' })
  await expect(button).not.toHaveClass(/changed/)
  await gold.fill('100000')
  await expect(button).toHaveClass(/changed/)
  await gold.fill('68')
  await expect(button).not.toHaveClass(/changed/)
  // The game font's - and + step it as typing would
  const steps = page.locator('fieldset[data-group="Currency"] label', { has: gold })
  await steps.locator('.spin-step.up').click()
  await expect(gold).toHaveValue('69')
  await expect(button).toHaveClass(/changed/)
  await steps.locator('.spin-step.down').click()
  await expect(gold).toHaveValue('68')
  // Held, + repeats until released. Watched from inside the page: each Playwright read of a value searches every label
  // on the page, and polling that hogs the main thread so the repeat timer hardly runs (on CI it never got past 73)
  await steps.locator('.spin-step.up').hover()
  await page.mouse.down()
  await page.waitForFunction(
    () =>
      Number(
        document.querySelector<HTMLInputElement>('fieldset[data-group="Currency"] label:last-of-type input')?.value,
      ) > 75,
  )
  await page.mouse.up()
  const held = await gold.inputValue()
  await page.waitForTimeout(300)
  await expect(gold).toHaveValue(held)
  await gold.fill('100000')

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download edited save' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('GRANDIA2_000.VMS')
  const out = await readFile(await file.path())
  expect(out.length).toBe(save.length)
  expect(out.readUInt32LE(0x2c0)).toBe(100000)
  // The header's description follows the save point name, and the CRC covers the edit
  expect(out.toString('ascii', 0x10, 0x30)).toBe('GRANDIA2 Garlyle Base'.padEnd(32, ' '))
  expect(out.readUInt16LE(0x46)).toBe(crc(out))
})

test('within game rules, eggs are have-it-or-not checkboxes; without, numbers again', async ({ page }) => {
  await openSave(page)
  const rules = page.getByLabel('Game rules')
  // Locked on until dangerous edits are allowed
  await expect(rules).toBeChecked()
  await expect(rules).toBeDisabled()
  await expect(rules).toHaveAccessibleDescription(/the game's limits/i)
  const eggBox = page.getByRole('checkbox', { name: 'Holy Egg' })
  const eggNumber = page.getByRole('spinbutton', { name: 'Holy Egg' })
  const download = async () => {
    const event = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download edited save' }).click()
    return readFile(await (await event).path())
  }
  await expect(eggNumber).toBeHidden()
  await expect(eggBox).not.toBeChecked()
  // Clicking the name toggles it, like any checkbox label (its Magic button doesn't)
  await eggBox.locator('..').click({ position: { x: 40, y: 12 } })
  await expect(eggBox).toBeChecked()
  await expect(page.getByRole('button', { name: 'Download edited save' })).toHaveClass(/changed/)
  expect((await download())[0xd71]).toBe(1)

  // Off: a number input up to 99, showing the same value
  await liftRules(page)
  await expect(eggBox).toBeHidden()
  await expect(eggNumber).toHaveValue('1')
  await eggNumber.fill('2')
  // Back on with 2: the number stays, flagged invalid, and the browser's validation stops the download
  await rules.check()
  await expect(eggBox).toBeHidden()
  expect(await eggNumber.evaluate((e: HTMLInputElement) => e.validity.valid)).toBe(false)
  const gold = page.getByRole('spinbutton', { name: 'Gold', exact: true })
  const originalGold = await gold.inputValue()
  await gold.fill('10000000')
  const issues = page.getByRole('button', { name: 'Issues (2)' })
  await expect(issues).toBeVisible()
  await issues.click()
  const goldIssue = page.getByRole('button', { name: /Gold:/ })
  await expect(page.getByRole('button', { name: /Holy Egg:/ })).toBeVisible()
  await goldIssue.click()
  await expect(gold).toBeFocused()
  await expect(page.locator('#issues-list')).toBeHidden()
  await gold.fill(originalGold)
  let downloaded = false
  page.on('download', () => {
    downloaded = true
  })
  await page.getByRole('button', { name: 'Download edited save' }).click()
  await page.waitForTimeout(200)
  expect(downloaded).toBe(false)
  await rules.uncheck()
  await expect(page.getByRole('button', { name: /^Issues/ })).toBeHidden()
  expect((await download())[0xd71]).toBe(2)
  // Unticking dangerous edits puts the rules back and locks them
  await page.getByLabel(/Allow dangerous edits/).uncheck()
  await expect(rules).toBeChecked()
  await expect(rules).toBeDisabled()
})

test('an equipped egg shows ticked and greyed out, and moves back to the items when taken off', async ({ page }) => {
  // Ryudo has the Holy Egg on; the items hold the Chaos Egg
  const save = vms((v) => {
    v.setUint16(0x352, 0xd71 - 0xab4, true)
    v.setUint8(0xd72, 1)
  })
  await openSave(page, save)
  const eggs = page.locator('fieldset[data-group="Eggs"]')
  const holy = eggs.getByRole('checkbox', { name: 'Holy Egg', exact: true })
  const chaos = eggs.getByRole('checkbox', { name: 'Chaos Egg', exact: true })
  const holyCount = page
    .locator('label', { has: page.getByRole('checkbox', { name: 'Holy Egg', exact: true }) })
    .locator('input[type="number"]')
  await expect(holy).toBeChecked()
  await expect(holy).toBeDisabled()
  await expect(chaos).toBeEnabled()
  // Max! doesn't add a second one
  await eggs.getByRole('button', { name: 'Max Eggs' }).click()
  await expect(holyCount).toHaveValue('0')
  // Swapped for the Chaos Egg
  await page.locator('fieldset[data-group="Ryudo"]').getByRole('button', { name: 'Equipment' }).click()
  const dialog = page.getByRole('dialog', { name: "Ryudo's equipment" })
  await dialog.getByRole('button', { name: 'Mana Egg: Holy Egg' }).click()
  await dialog
    .locator('#equip-list')
    .getByRole('button', { name: /^Chaos Egg/ })
    .click()
  await page.keyboard.press('Escape')
  await expect(holy).toBeEnabled()
  await expect(holy).toBeChecked()
  await expect(chaos).toBeDisabled()
  await expect(chaos).toBeChecked()
  const event = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download edited save' }).click()
  const out = await readFile(await (await event).path())
  expect([out[0xd71], out[0xd72]]).toEqual([1, 0])

  // Someone not met yet: a new game has Millenia holding the Chaos Egg
  await page.goto('/')
  const early = vms((v) => {
    v.setUint16(0xebc, 0)
    v.setUint16(0x308 + 2 * 0x6c + 0x4a, 0xd72 - 0xab4, true)
  })
  await openSave(page, early)
  await expect(chaos).toBeEnabled()
  await expect(chaos).not.toBeChecked()
})

test('changes show on their row and window, Reset puts them back, and unsaved ones are asked about', async ({
  page,
}) => {
  await openSave(page)
  await expect(page.locator('#status')).toContainText('Loaded G.VMS')
  const gold = page.getByRole('spinbutton', { name: 'Gold', exact: true })
  const originalGold = await gold.inputValue()
  const strength = page.locator('fieldset[data-group="Ryudo"]').getByLabel('Strength')
  const originalStrength = await strength.inputValue()
  const changedStrength = String(Number(originalStrength) + 1)
  const reset = page.getByRole('button', { name: 'Reset all' })
  await expect(reset).toBeDisabled()
  await gold.fill('500')
  await expect(page.locator('label', { has: gold })).toHaveClass(/changed/)
  await expect(page.locator('fieldset[data-group="Currency"]')).toHaveClass(/changed/)
  await expect(page.locator('fieldset[data-group="Metadata"]')).not.toHaveClass(/changed/)
  await strength.fill(changedStrength)
  // A picker's value has no row to show: its window does
  await page.locator('fieldset[data-group="Ryudo"]').getByRole('button', { name: 'Equipment' }).click()
  await page
    .locator('#equip-list')
    .getByRole('button', { name: /^Thor Sword/ })
    .click()
  await page.keyboard.press('Escape')
  await expect(page.locator('fieldset[data-group="Ryudo"]')).toHaveClass(/changed/)
  // Download stays on screen, however far down the page
  await page.locator('fieldset').last().scrollIntoViewIfNeeded()
  await expect(page.getByRole('button', { name: 'Download edited save' })).toBeInViewport()
  // Opening another file with edits not downloaded asks first; declining keeps them
  let asked = ''
  page.once('dialog', (dialog) => {
    asked = dialog.message()
    dialog.dismiss()
  })
  await openSave(page, vms(), 'H.VMS')
  expect(asked).toMatch(/Discard your changes to G.VMS/)
  await expect(gold).toHaveValue('500')
  const changes = page.getByRole('button', { name: 'Changes (3)' })
  await changes.click()
  const changesDialog = page.getByRole('dialog', { name: 'Pending changes' })
  await expect(changesDialog).toBeVisible()
  const goldChange = changesDialog.locator('#changes-list li').filter({ hasText: 'Gold:' })
  await expect(goldChange).toContainText(`${originalGold} -> 500`)
  const strengthChange = changesDialog.locator('#changes-list li').filter({ hasText: 'Ryudo Strength:' })
  await expect(strengthChange).toContainText(`${originalStrength} -> ${changedStrength}`)
  // An item by name, not its number
  await expect(changesDialog.locator('#changes-list')).toContainText('Ryudo Weapon: Nothing -> Thor Sword')
  await goldChange.getByRole('button', { name: 'Reset Gold' }).click()
  await expect(gold).toHaveValue(originalGold)
  await expect(page.getByRole('button', { name: 'Changes (2)' })).toBeVisible()
  await expect(page.locator('fieldset[data-group="Currency"]')).not.toHaveClass(/changed/)
  await expect(page.locator('fieldset[data-group="Ryudo"]')).toHaveClass(/changed/)
  await strengthChange.getByRole('button', { name: 'Reset Ryudo Strength' }).click()
  await expect(strength).toHaveValue(originalStrength)
  await expect(page.getByRole('button', { name: 'Changes (1)' })).toBeVisible()
  await expect(page.locator('fieldset[data-group="Ryudo"]')).toHaveClass(/changed/)
  await changesDialog.getByRole('button', { name: 'Close' }).click()
  await expect(changesDialog).toBeHidden()
  await reset.click()
  await expect(gold).not.toHaveValue('500')
  await expect(page.locator('fieldset.changed')).toHaveCount(0)
  await expect(reset).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Download edited save' })).not.toHaveClass(/changed/)
  await expect(page.getByRole('button', { name: /^Changes/ })).toBeHidden()
  // Downloaded edits still list as changes, but looking at them doesn't make them unsaved again: no question (which
  // Playwright would dismiss, leaving G.VMS open)
  await gold.fill('500')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download edited save' }).click()
  await download
  await page.getByRole('button', { name: 'Changes (1)' }).click()
  await expect(goldChange).toContainText(`${originalGold} -> 500`)
  await changesDialog.getByRole('button', { name: 'Close' }).click()
  await openSave(page, vms(), 'H.VMS')
  await expect(page.locator('#status')).toContainText('Loaded H.VMS')
})

// The Look menu's choice by name (its label goes on with a note), opening the menu if it isn't
const pickLook = async (page: Page, name: string) => {
  const menu = page.getByRole('dialog', { name: 'Look' })
  if (!(await menu.isVisible())) await page.getByRole('button', { name: 'Look' }).click()
  await menu.getByRole('radio', { name: new RegExp(`^${name}`) }).check()
}

test('the Look menu: bare words by default, then borders, or still, remembered', async ({ page }) => {
  await openSave(page)
  const html = page.locator('html')
  const download = page.getByRole('button', { name: 'Download edited save' })
  const look = () =>
    download.evaluate((e) => {
      const s = getComputedStyle(e)
      return [s.borderTopColor, s.backgroundColor, getComputedStyle(document.body, '::before').animationPlayState]
    })
  const yellow = 'rgb(248, 216, 80)'
  const fill = 'rgb(32, 40, 96)'
  const none = 'rgba(0, 0, 0, 0)'
  await expect(html).toHaveAttribute('data-look', 'faithful')
  expect(await look()).toEqual([none, none, 'running'])
  await page.getByRole('button', { name: 'Look' }).click()
  await expect(page.getByRole('radio', { name: /^Faithful/ })).toBeChecked()
  await pickLook(page, 'Buttons with borders')
  await expect(html).toHaveAttribute('data-look', 'borders')
  expect(await look()).toEqual([yellow, fill, 'running'])
  await pickLook(page, 'Reduce motion')
  expect(await look()).toEqual([yellow, fill, 'paused'])
  await page.getByRole('dialog', { name: 'Look' }).getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('dialog', { name: 'Look' })).toBeHidden()
  await page.reload()
  await expect(html).toHaveAttribute('data-look', 'reduce-motion')
  await page.getByRole('button', { name: 'Look' }).click()
  await expect(page.getByRole('radio', { name: /^Reduce motion/ })).toBeChecked()
})

test("the Language menu: the game's own names in French and Japanese, remembered, and linkable", async ({ page }) => {
  await page.goto('/?lang=fr')
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
  await openSave(page)
  await expect(page.locator('#status')).toHaveText(/^G\.VMS chargé\. /)
  await expect(page.getByRole('spinbutton', { name: 'Or', exact: true })).toBeVisible()
  // Item, area and room names from the PC version's French text
  await expect(page.getByLabel('Élixir miracul.')).toBeVisible()
  await expect(page.locator('#location')).toHaveText('AUBERGE DE CARBO, VILLAGE DE CARBO')
  // Accented letters are the game font's, drawn on the canvas like the rest
  expect(await page.evaluate(() => document.fonts.check('24px Grandia', 'Élixir'))).toBe(true)

  // Picking a language reloads in it and remembers it over the browser's
  await page.getByRole('button', { name: 'Langue' }).click()
  await page.getByRole('radio', { name: '日本語' }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja')
  await expect(page).toHaveURL(/\?lang=ja$/)
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja')
  await expect(page.getByRole('button', { name: '言語' })).toBeVisible()
  await openSave(page)
  await expect(page.getByRole('spinbutton', { name: 'ゴールド', exact: true })).toBeVisible()
  // Japanese names show as text, not the drawn English ones
  await expect(page.locator('legend[data-face="ryudo"]')).toHaveText(/リュード/)
  await expect(page.locator('legend[data-face="ryudo"]')).not.toHaveCSS('--name-row', /./)
  // The Japanese glyphs are their own font and atlas, loaded only for Japanese, a moment after the text first shows
  await expect.poll(() => page.evaluate(() => document.fonts.check('24px Grandia', 'リュード'))).toBe(true)

  await page.getByRole('button', { name: '言語' }).click()
  await page.getByRole('radio', { name: 'English' }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
})

test("the tab shows the loaded save's icon, and the site's again after a bad file", async ({ page }) => {
  await page.goto('/')
  const favicon = page.locator('link[rel=icon]')
  const site = await favicon.getAttribute('href')
  await openSave(page)
  await expect(favicon).toHaveAttribute('href', /^data:image\/png;base64,/)
  await openSave(page, new Uint8Array(10), 'x.bin')
  await expect(favicon).toHaveAttribute('href', new RegExp(`${site}$`))
})

test('says what is wrong with a file that is not a Grandia II save', async ({ page }) => {
  await page.goto('/')
  const status = page.locator('#status')
  await openSave(page, new Uint8Array(10), 'x.bin')
  await expect(status).toContainText('Not a Dreamcast save file')
  await expect(page.locator('#editor')).toBeHidden()
  await openSave(page, new Uint8Array(108), 'GRANDIA2.VMI')
  await expect(status).toContainText('.VMI file, which only describes a save. Drop the .VMS file next to it instead')
  const other = vms((v) => new Uint8Array(v.buffer).set(new TextEncoder().encode('SOULCALIBUR     '), 0))
  await openSave(page, other, 'SOUL.VMS')
  await expect(status).toHaveText('This is a save for "SOULCALIBUR", not Grandia II')
  await expect(page.locator('#editor')).toBeHidden()
})

test('warns when the checksum is off, and the download fixes it', async ({ page }) => {
  const save = vms((v) => v.setUint32(0x2c0, 5, true))
  save[0x46] ^= 0xff
  await openSave(page, save)
  await expect(page.locator('#status')).toContainText("checksum doesn't match")
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download edited save' }).click()
  const out = await readFile(await (await download).path())
  expect(out.readUInt16LE(0x46)).toBe(crc(out))
})

test('opens the Grandia save in a whole VMU image and downloads the whole image', async ({ page }) => {
  const card = emptyVmu()
  importDci(card, dci(vms((v) => v.setUint32(0x2c0, 77, true))))
  await openSave(page, card, 'vmu_save_A1.bin')
  // A VMU image opens its VMU window, and nothing shows until a save is picked there
  await expect(page.locator('#status')).toHaveText('Pick a save on vmu_save_A1.bin')
  const vmu = page.getByRole('dialog', { name: 'Dreamcast saves' })
  // Its one save, then the game's other nine slots, empty
  await expect(vmu.getByRole('listitem').first()).toHaveText(
    'Slot 1 (GRANDIA2_000): CARBO INNEditDownloadReplaceExample saveFile',
  )
  await expect(vmu.getByRole('listitem')).toHaveCount(10)
  await expect(vmu.getByRole('listitem').last()).toHaveText('Slot 10 (GRANDIA2_009): emptySetExample saveFile')
  // Each slot's options are hidden until its Replace / Set
  await expect(vmu.locator('.card-into:visible')).toHaveCount(0)
  // Replace / Set shows the slot's options, one slot's at a time
  await vmu.getByRole('button', { name: 'Replace GRANDIA2_000', exact: true }).click()
  await expect(vmu.getByRole('button', { name: 'Replace GRANDIA2_000 with a file' })).toBeVisible()
  await vmu.getByRole('button', { name: 'Set GRANDIA2_009' }).click()
  await expect(vmu.locator('.card-into:visible')).toHaveCount(1)
  await expect(vmu.getByRole('button', { name: 'Put a file in GRANDIA2_009' })).toBeVisible()
  // Download takes one save off the card as a .VMS, leaving the window open
  const one = page.waitForEvent('download')
  await vmu.getByRole('button', { name: 'Download GRANDIA2_000' }).click()
  expect((await one).suggestedFilename()).toBe('GRANDIA2_000.VMS')
  expect((await readFile(await (await one).path())).length).toBe(9 * 512)
  await vmu.getByRole('button', { name: 'Close' }).click()
  const gold = page.getByRole('spinbutton', { name: 'Gold', exact: true })
  await expect(gold).toBeHidden()
  await page.getByRole('button', { name: 'Pick a save' }).click()
  await vmu.getByRole('button', { name: 'Edit GRANDIA2_000' }).click()
  await expect(page.locator('#status')).toHaveText(/^Loaded GRANDIA2_000 from the VMU image\. Keep a copy/)
  await expect(page.getByRole('button', { name: 'Pick a save' })).toBeHidden()
  await expect(gold).toHaveValue('77')
  await gold.fill('1234')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download edited save' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('vmu_save_A1.bin')
  const out = new Uint8Array(await readFile(await file.path()))
  expect(out.length).toBe(card.length)
  // Reopen the downloaded card and check the edit landed in its GRANDIA2_000
  await openSave(page, out, 'vmu_save_A1.bin')
  await vmu.getByRole('button', { name: 'Edit GRANDIA2_000' }).click()
  await expect(gold).toHaveValue('1234')
  await expect(page.locator('#status')).not.toContainText('checksum')
})

test('the VMU window edits another save on the card and replaces one with a PC save or an example save', async ({
  page,
}) => {
  const card = emptyVmu()
  importDci(
    card,
    dci(
      vms((v) => v.setUint32(0x2c0, 11, true)),
      'GRANDIA2_000',
    ),
  )
  importDci(
    card,
    dci(
      vms((v) => v.setUint32(0x2c0, 22, true)),
      'GRANDIA2_001',
    ),
  )
  await openSave(page, card, 'vmu_save_A1.bin')
  const vmu = page.getByRole('dialog', { name: 'Dreamcast saves' })
  const download = page.getByRole('button', { name: 'Download edited save' })
  const gold = page.getByRole('spinbutton', { name: 'Gold', exact: true })
  await expect(vmu.getByRole('listitem')).toHaveCount(10)
  await vmu.getByRole('button', { name: 'Edit GRANDIA2_001' }).click()
  await expect(gold).toHaveValue('22')
  await expect(download).not.toHaveClass(/changed/)

  // A PC save in place of GRANDIA2_000: the card reopens at it, and Download is lit though no field changed
  const pc = vms((v) => {
    v.setUint16(0x40, 0, true)
    v.setUint32(0x2c0, 4321, true)
  })
  await page.getByRole('button', { name: 'VMU', exact: true }).click()
  await vmu.getByRole('button', { name: 'Replace GRANDIA2_000', exact: true }).click()
  const chooser = page.waitForEvent('filechooser')
  await vmu.getByRole('button', { name: 'Replace GRANDIA2_000 with a file' }).click()
  await (await chooser).setFiles(upload('GRANDIA2_005.VMS', pc))
  await expect(page.locator('#status')).toHaveText('Replaced GRANDIA2_000 with GRANDIA2_005.VMS. Download to keep it')
  await expect(gold).toHaveValue('4321')
  await expect(download).toHaveClass(/changed/)
  // File leaves the VMU window open

  // Switching saves keeps the replacement, without asking (no field was edited)
  await expect(vmu).toBeVisible()
  await vmu.getByRole('button', { name: 'Edit GRANDIA2_001' }).click()
  await expect(gold).toHaveValue('22')
  await expect(download).toHaveClass(/changed/)

  // An example save in place of GRANDIA2_001, through the Saves window
  await page.getByRole('button', { name: 'VMU', exact: true }).click()
  await vmu.getByRole('button', { name: 'Replace GRANDIA2_001', exact: true }).click()
  await vmu.getByRole('button', { name: 'Replace GRANDIA2_001 with an example save' }).click()
  const saves = page.getByRole('dialog', { name: 'Example saves' })
  await expect(saves).toContainText('Pick the save to put in place of GRANDIA2_001')
  await saves.locator('#saves-list button').first().click()
  await expect(page.locator('#status')).toHaveText(
    /^Replaced GRANDIA2_001 with GRANDIA2_.*\.VMS\. Download to keep it$/,
  )
  await expect(gold).not.toHaveValue('22')
  // The VMU window was under the Saves window and is still open
  await expect(saves).toBeHidden()
  await expect(vmu.getByRole('listitem').nth(1)).toContainText('Slot 2 (GRANDIA2_001): ')
  await vmu.getByRole('button', { name: 'Close' }).click()

  const file = page.waitForEvent('download')
  await download.click()
  const out = new Uint8Array(await readFile(await (await file).path()))
  await openSave(page, out, 'vmu_save_A1.bin')
  await vmu.getByRole('button', { name: 'Edit GRANDIA2_000' }).click()
  await expect(gold).toHaveValue('4321')
  await expect(page.locator('#status')).not.toContainText('checksum')
})

test('the VMU window puts a PC save into an empty slot as a new file, under a header from the card', async ({
  page,
}) => {
  const card = emptyVmu()
  importDci(
    card,
    dci(
      vms((v) => v.setUint32(0x2c0, 11, true)),
      'GRANDIA2_000',
    ),
  )
  await openSave(page, card, 'vmu_save_A1.bin')
  const vmu = page.getByRole('dialog', { name: 'Dreamcast saves' })
  const pc = vms((v) => {
    v.setUint16(0x40, 0, true)
    v.setUint32(0x2c0, 4321, true)
  })
  await vmu.getByRole('button', { name: 'Set GRANDIA2_009' }).click()
  const chooser = page.waitForEvent('filechooser')
  await vmu.getByRole('button', { name: 'Put a file in GRANDIA2_009' }).click()
  await (await chooser).setFiles(upload('GRANDIA2_005.VMS', pc))
  await expect(page.locator('#status')).toHaveText('Put GRANDIA2_005.VMS in GRANDIA2_009. Download to keep it')
  await expect(page.getByRole('spinbutton', { name: 'Gold', exact: true })).toHaveValue('4321')
  // Still open, the slot showing its new save
  await expect(vmu.getByRole('listitem').last()).toHaveText(
    'Slot 10 (GRANDIA2_009): CARBO INN(open)DownloadReplaceExample saveFile',
  )
  await expect(vmu.getByRole('listitem').first()).toContainText('Slot 1 (GRANDIA2_000): CARBO INN')
  await vmu.getByRole('button', { name: 'Close' }).click()

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download edited save' }).click()
  const out = new Uint8Array(await readFile(await (await download).path()))
  // The new file is a Dreamcast save: the card's save's header (one icon) and a good CRC
  await openSave(page, out, 'vmu_save_A1.bin')
  await vmu.getByRole('button', { name: 'Edit GRANDIA2_009' }).click()
  await expect(page.getByRole('spinbutton', { name: 'Gold', exact: true })).toHaveValue('4321')
  await expect(page.locator('#status')).toHaveText(/^Loaded GRANDIA2_009 from the VMU image/)
  await expect(page.locator('#status')).not.toContainText('checksum')
})

test('opens a .dci and downloads it as a .dci', async ({ page }) => {
  const file = dci(vms((v) => v.setUint32(0x2c0, 331, true)))
  const header = Buffer.from(file.subarray(0, 32))
  await openSave(page, file, 'grandia-ii.606.dci')

  const gold = page.getByRole('spinbutton', { name: 'Gold', exact: true })
  await expect(gold).toHaveValue('331')
  await gold.fill('5000')

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download edited save' }).click()
  const saved = await download
  expect(saved.suggestedFilename()).toBe('grandia-ii.606.dci')
  // .dci body has each 4-byte word reversed, so a little endian u32 reads as big endian
  const out = await readFile(await saved.path())
  expect(out.subarray(0, 32)).toEqual(header)
  expect(out.subarray(32).swap32().readUInt32LE(0x2c0)).toBe(5000)
})

test('bitmap text is off by default; ticked, text is drawn on a canvas over see-through real text', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator('html')).not.toHaveClass(/bitmap-text/)
  await page.evaluate(() => localStorage.setItem('pixel-text', '1'))
  await page.reload()
  await expect(page.locator('html')).toHaveClass(/bitmap-text/)
  await expect(page.locator('canvas#bitmap-text')).toBeAttached()
  // The real heading text is still there for selection and screen readers, just not painted
  await expect(page.locator('h1')).toHaveCSS('-webkit-text-fill-color', 'rgba(0, 0, 0, 0)')
})

test('numbers show in the game\'s digit sprites, item counts as "x99", each cut cleanly from its 12px cell', async ({
  page,
}) => {
  await openSave(page, (v) => v.setUint32(0x2c0, 305, true))
  // Each sprite's cell in /ui/digits.png: x, then each digit's (digit + 1); -1 for an item count's blank tens
  const cells = (input: ReturnType<Page['getByLabel']>) =>
    input
      .locator('xpath=..')
      .locator('.digits i')
      .evaluateAll((is) =>
        is.map((i) =>
          i.classList.contains('blank') ? -1 : Number((i as HTMLElement).style.getPropertyValue('--cell')),
        ),
      )
  // Loaded: Gold as is
  const gold = page.getByRole('spinbutton', { name: 'Gold', exact: true })
  expect(await cells(gold)).toEqual([4, 1, 6])
  // Typed: an item count, led by the x
  const elixir = page.getByLabel('Miracle Elixir')
  await elixir.fill('19')
  expect(await cells(elixir)).toEqual([0, 2, 10])
  // One digit right-aligned in two, as the item menu's "x 5"
  await elixir.fill('5')
  expect(await cells(elixir)).toEqual([0, -1, 6])
  // Not a whole number yet: no sprites, the text shows
  await elixir.fill('')
  expect(await cells(elixir)).toEqual([])
  await expect(elixir).not.toHaveAttribute('data-digits')
  // Set from code, with no event: Remaining EXP worked out from a new level
  const ryudo = page.locator('fieldset[data-group="Ryudo"]')
  await ryudo.getByLabel('Level', { exact: true }).fill('2')
  const remaining = ryudo.getByLabel('Remaining EXP')
  expect(await cells(remaining)).toEqual([...(await remaining.inputValue())].map((d) => Number(d) + 1))

  // The strip itself: every glyph inside its own cell, column 0 clear, so no neighbour's edge shows beside it
  const edges = await page.evaluate(async () => {
    const img = new Image()
    img.src = '/ui/digits.png'
    await img.decode()
    const ctx = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext(
      '2d',
    ) as CanvasRenderingContext2D
    ctx.drawImage(img, 0, 0)
    const { data } = ctx.getImageData(0, 0, img.width, img.height)
    const lit = (x: number) => [...Array(img.height).keys()].some((y) => data[(y * img.width + x) * 4 + 3])
    return [...Array(img.width / 12).keys()].map((c) => {
      const cols = [...Array(12).keys()].filter((x) => lit(c * 12 + x))
      return [img.width, cols[0] > 0, cols.length > 0]
    })
  })
  expect(edges).toEqual(Array(14).fill([168, true, true]))
})

test("a row pointed at by its name gets the game's selection bar, but not while pointing at its number", async ({
  page,
}) => {
  await openSave(page)
  const row = page.locator('fieldset[data-group="Currency"] label').first()
  await row.hover({ position: { x: 3, y: 10 } })
  await expect(row).toHaveCSS('background-image', /linear-gradient/)
  await row.locator('input').hover()
  await expect(row).toHaveCSS('background-image', 'none')
})

test('Boring CSS in the Look menu swaps to the boring stylesheet and back, kept in the URL', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pixel-text', '1'))
  await page.goto('/')
  const h1 = page.locator('h1')
  await expect(h1).toHaveCSS('font-family', /Grandia/)
  await pickLook(page, 'Boring CSS')
  await expect(h1).not.toHaveCSS('font-family', /Grandia/)
  await expect(page.locator('html')).not.toHaveClass(/bitmap-text/)
  await expect(page.locator('canvas#bitmap-text')).not.toBeAttached()
  await expect(page).toHaveURL(/[?&]css=boring/)
  await pickLook(page, 'Buttons with borders')
  await expect(h1).toHaveCSS('font-family', /Grandia/)
  await expect(page.locator('html')).toHaveClass(/bitmap-text/)
  await expect(page).not.toHaveURL(/css=/)
  // The URL starts it boring too
  await page.goto('/?css=boring')
  await expect(page.locator('html')).toHaveAttribute('data-look', 'boring')
  await expect(h1).not.toHaveCSS('font-family', /Grandia/)
  await expect(page.locator('canvas#bitmap-text')).not.toBeAttached()
})

test("each character's Equipment picker offers what they can equip and sets the slot", async ({ page }) => {
  await openSave(
    page,
    vms((v) => v.setUint8(0xd3f, 1)), // Lion Boots in the items
  )
  const ryudo = page.locator('fieldset[data-group="Ryudo"]')
  await ryudo.getByRole('button', { name: 'Equipment' }).click()
  const dialog = page.getByRole('dialog', { name: "Ryudo's equipment" })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Weapon: nothing' })).toHaveAttribute('aria-pressed', 'true')
  const list = dialog.locator('#equip-list')
  // Swords for Ryudo, not Elena's staves
  await expect(list.getByRole('button', { name: /^Thor Sword/ })).toBeVisible()
  await expect(list.getByRole('button', { name: /^Holy Ghost Staff/ })).toHaveCount(0)
  await list.getByRole('button', { name: /^Thor Sword/ }).click()
  await expect(dialog.getByRole('button', { name: 'Weapon: Thor Sword' })).toBeVisible()
  // Optimise shows only while something could be better: here a slot with nothing on
  const optimise = dialog.getByRole('button', { name: 'Optimise' })
  await expect(optimise).toBeVisible()
  await optimise.click()
  await expect(dialog.getByRole('button', { name: 'Footwear: Lion Boots' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Weapon: Thor Sword' })).toBeVisible()
  await expect(optimise).toBeHidden()
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused()
  // Another slot: its own list
  await dialog.getByRole('button', { name: 'Mana Egg: nothing' }).click()
  await list.getByRole('button', { name: /^Holy Egg/ }).click()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  const event = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download edited save' }).click()
  const out = await readFile(await (await event).path())
  const view = new DataView(out.buffer, out.byteOffset)
  // Slots hold item record numbers: the item's save offset less 0xAB4
  expect(view.getUint16(0x348, true)).toBe(0xbe2 - 0xab4)
  expect(view.getUint16(0x352, true)).toBe(0xd71 - 0xab4)
})

test('the Moves and Mana Egg pickers set a slot and its level', async ({ page }) => {
  await openSave(page)
  // Opened from far down the page, the page stays where it is: the picker is over the viewport, not at the page's top
  await page.locator('fieldset[data-group="Eggs"]').scrollIntoViewIfNeeded()
  const scrolled = await page.evaluate(() => scrollY)
  await page.getByRole('button', { name: 'Holy Egg magic' }).click()
  await expect(page.getByRole('dialog', { name: 'Holy Egg magic' })).toBeVisible()
  expect(await page.evaluate(() => scrollY)).toBe(scrolled)
  await page.keyboard.press('Escape')
  await page.locator('fieldset[data-group="Ryudo"]').getByRole('button', { name: 'Moves' }).click()
  const moves = page.getByRole('dialog', { name: "Ryudo's moves" })
  // With game limits each slot holds what the game put there: only the level changes
  const move = moves.getByLabel('Move 3', { exact: true })
  await expect(move).toBeDisabled()
  await expect(move.locator('option:checked')).toHaveText('Purple Lightning')
  const moveLevel = moves.getByLabel('Move 3 level')
  const before = await moveLevel.inputValue()
  await moveLevel.focus()
  await page.keyboard.type('5')
  await expect(moveLevel).toHaveValue(before)
  await stepUpTo(moveLevel, 5)
  await page.keyboard.press('Escape')
  // Without, any spell
  await liftRules(page)
  await page.getByRole('button', { name: 'Chaos Egg magic' }).click()
  const egg = page.getByRole('dialog', { name: 'Chaos Egg magic' })
  await egg.getByLabel('Chaos Egg 2', { exact: true }).selectOption('Meteor Strike')
  const eggLevel = egg.getByLabel('Chaos Egg 2 level')
  await eggLevel.fill('2')
  const eggLevelControls = eggLevel.locator('..')
  await eggLevelControls.locator('.spin-step.up').click()
  await expect(eggLevel).toHaveValue('3')
  await eggLevelControls.locator('.spin-step.down').click()
  await expect(eggLevel).toHaveValue('2')
  await eggLevelControls.locator('.spin-step.up').click()
  await expect(eggLevel).toHaveValue('3')
  await page.keyboard.press('Escape')
  const event = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download edited save' }).click()
  const out = await readFile(await (await event).path())
  expect([out[0x5fc + 8], out[0x5fc + 9]]).toEqual([63, 5])
  expect([out[0x734 + 4], out[0x734 + 5]]).toEqual([23, 3])
})

test("a skill book's skills, and a character's equipped skills from them", async ({ page }) => {
  await openSave(page)
  await page.getByRole('button', { name: 'Book of Wizards skills' }).click()
  const book = page.getByRole('dialog', { name: 'Book of Wizards' })
  await expect(book.getByLabel('Book of Wizards 2', { exact: true })).toBeDisabled()
  const bookLevel = book.getByLabel('Book of Wizards 2 level')
  await stepUpTo(bookLevel, 3)
  await expect(bookLevel).toHaveValue('3')
  await page.keyboard.press('Escape')
  await page.locator('fieldset[data-group="Ryudo"]').getByRole('button', { name: 'Skills' }).click()
  const skills = page.getByRole('dialog', { name: "Ryudo's skills" })
  // With game limits, only learned skills: a new game has just the tutorial book's Intelligence
  await expect(skills.getByLabel('Skill 1', { exact: true }).locator('option')).toHaveText([
    'None',
    'Intelligence Lv 3 (Book of Wizards)',
    'Intelligence Lv 1 (Book of Learning)',
  ])
  // and only as many slots as Ryudo's Skill Slots (1 in the fixture): the game ignores the rest
  await expect(skills.getByLabel('Skill 2', { exact: true })).toHaveCount(0)
  await skills.getByLabel('Skill 1', { exact: true }).selectOption('Intelligence Lv 3 (Book of Wizards)')
  await page.keyboard.press('Escape')
  // A book's skill goes to one character: Elena can't take that one too, but the same skill from another book is fine
  await page.locator('fieldset[data-group="Elena"]').getByRole('button', { name: 'Skills' }).click()
  const elena = page.getByRole('dialog', { name: "Elena's skills" }).getByLabel('Skill 1', { exact: true })
  await expect(elena.locator('option', { hasText: 'Book of Wizards' })).toHaveText(
    "Intelligence Lv 3 (Book of Wizards), Ryudo's",
  )
  await expect(elena.locator('option', { hasText: 'Book of Wizards' })).toBeDisabled()
  await expect(elena.locator('option', { hasText: 'Book of Learning' })).toBeEnabled()
  await page.keyboard.press('Escape')
  const event = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download edited save' }).click()
  const out = await readFile(await (await event).path())
  // Book of Wizards' slot 2 (0x9EC + 4): Intelligence (8), level 3
  expect([out[0x9f0], out[0x9f1]]).toEqual([8, 3])
  // Ryudo's skill 1: Book of Wizards (its item record, 0x34) and its second skill (1)
  expect([out[0x308 + 0x4d], out[0x308 + 0x53]]).toEqual([0x34, 1])
})

test('character stats, Hard Mode and the items behind "Show everything"', async ({ page }) => {
  // Thor Sword (an extra item) already over the cap: shown regardless, so the blocked download has somewhere to point
  await openSave(page, (v) => v.setUint8(0xbe2, 100))
  await expect(page.getByLabel('Granasaber')).toBeVisible()
  // The game's own description as the tooltip
  await expect(page.locator('label', { hasText: 'Granasaber' })).toHaveAttribute(
    'title',
    '+150 ATK  Cuts SP consumption by 15%',
  )
  // ...shown in a game window instead of the browser's box: the title steps aside while it shows, and comes back
  const granasaber = page.locator('label', { hasText: 'Granasaber' })
  const tooltip = page.getByRole('tooltip')
  await granasaber.hover()
  await expect(tooltip).toHaveText('+150 ATK  Cuts SP consumption by 15%')
  await expect(granasaber).not.toHaveAttribute('title')
  await expect(granasaber).toHaveAttribute('aria-describedby', 'tooltip')
  await page.mouse.move(0, 0)
  await expect(tooltip).toBeHidden()
  await expect(granasaber).toHaveAttribute('title', '+150 ATK  Cuts SP consumption by 15%')
  // and on keyboard focus, at once
  await page.getByLabel(/Show everything/).focus()
  await page.keyboard.press('Tab')
  await expect(tooltip).toHaveText("Hide characters you haven't met yet")
  await page.keyboard.press('Escape')
  await expect(tooltip).toBeHidden()
  await expect(page.getByLabel('Icefang Sword')).toBeHidden()
  await expect(page.getByLabel('Thor Sword')).toBeVisible()
  await page.getByLabel(/Show everything/).check()
  await expect(page.getByLabel('Icefang Sword')).toBeVisible()
  await page.getByLabel(/Show everything/).uncheck()
  await expect(page.getByLabel('Icefang Sword')).toBeHidden()
  // Fixed, it stays put until the next load or toggle
  await page.getByLabel('Thor Sword').fill('5')
  await expect(page.getByLabel('Thor Sword')).toBeVisible()

  const strength = page.locator('fieldset[data-group="Tio"]').getByLabel('Strength')
  await strength.fill('1000')
  expect(await strength.evaluate((e: HTMLInputElement) => e.validity.valid)).toBe(false)
  await strength.fill('999')
  await page.getByRole('checkbox', { name: 'Hard Mode' }).check()
  const event = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download edited save' }).click()
  const out = new DataView((await readFile(await (await event).path())).buffer)
  expect(out.getUint16(0x308 + 4 * 0x6c + 0x28, true)).toBe(999)
  expect(out.getUint8(0x2b6)).toBe(1)
  expect(out.getUint8(0xbe2)).toBe(5)
})

test('with game limits on, level, exp and remaining exp move together; HP shows as value / max', async ({ page }) => {
  await openSave(page)
  const ryudo = page.locator('fieldset[data-group="Ryudo"]')
  const level = ryudo.getByLabel('Level', { exact: true })
  const exp = ryudo.getByLabel('EXP', { exact: true })
  const remaining = ryudo.getByLabel('Remaining EXP')
  await expect(remaining).toHaveJSProperty('readOnly', true)
  // EXP leads the level
  await exp.fill('129977')
  await expect(level).toHaveValue('57')
  await expect(remaining).toHaveValue('2504')
  // A level moves EXP to its start
  await level.fill('58')
  await expect(exp).toHaveValue('132481')
  await expect(remaining).toHaveValue('13943')
  // Skill Slots follow the level too: one every 10 levels, up to 6
  const slots = ryudo.getByLabel('Skill Slots')
  await expect(slots).toHaveValue('6')
  await expect(slots).toHaveJSProperty('readOnly', true)
  await level.fill('12')
  await expect(slots).toHaveValue('2')
  await level.fill('58')

  // Off: each is its own number again, and a mismatch is allowed
  await liftRules(page)
  await expect(remaining).toHaveJSProperty('readOnly', false)
  await remaining.fill('5')
  expect(await exp.evaluate((e: HTMLInputElement) => e.validity.valid)).toBe(true)
  // Back on, the mismatch shows on EXP and blocks the download until EXP or Level is edited
  await page.getByLabel('Game rules').check()
  expect(await exp.evaluate((e: HTMLInputElement) => e.validity.valid)).toBe(false)
  await level.fill('58')
  expect(await exp.evaluate((e: HTMLInputElement) => e.validity.valid)).toBe(true)
  await expect(remaining).toHaveValue('13943')

  // HP itself isn't typed with the rules on: the window's Recover fills HP, MP and SP to each max plus equipped skills
  // (none here), showing only while one is below that
  const hp = ryudo.getByLabel('HP', { exact: true })
  const recover = ryudo.getByRole('button', { name: 'Recover Ryudo' })
  await expect(hp).toHaveJSProperty('readOnly', true)
  await ryudo.getByLabel('Max HP').fill('3316')
  // Inside the title bar, not over its edge
  const bar = await ryudo.locator('.window-actions').boundingBox()
  const button = await recover.boundingBox()
  expect((button?.y ?? 0) + (button?.height ?? 0)).toBeLessThanOrEqual((bar?.y ?? 0) + (bar?.height ?? 0) + 0.5)
  await recover.click()
  await expect(hp).toHaveValue('3316')
  await expect(recover).toBeHidden()
  await expect(ryudo.locator('label', { hasText: /^HP/ })).toContainText('/')
  const event = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download edited save' }).click()
  const out = new DataView((await readFile(await (await event).path())).buffer)
  expect(out.getUint8(0x31a)).toBe(58)
  expect(out.getUint32(0x31c, true)).toBe(132481)
  expect(out.getUint32(0x320, true)).toBe(13943)
  expect(out.getUint16(0x326, true)).toBe(3316)
  expect(out.getUint16(0x324, true)).toBe(3316)

  // Off (dangerous edits are still on from above): HP is a number again; below full, Recover is back
  await page.getByLabel('Game rules').uncheck()
  await expect(hp).toHaveJSProperty('readOnly', false)
  await hp.fill('10')
  await expect(recover).toBeVisible()
  await hp.fill('4116')
  await expect(hp).toHaveValue('4116')
  await expect(recover).toBeHidden()
})

test('shows only the party, the others with Show everything, and not those the story has not reached', async ({
  page,
}) => {
  await page.goto('/')
  const shown = () =>
    page
      .locator('fieldset[data-group]:visible')
      .evaluateAll(
        (all, who) => all.map((e) => (e as HTMLElement).dataset.group ?? '').filter((g) => who.includes(g)),
        CHARACTERS,
      )
  // Ryudo and Millenia, with Elena and Roan met and away
  await openSave(page, (v) => {
    v.setUint16(0xebc, 0x3600, false)
    v.setUint8(0xfb4, 0xa0)
  })
  await expect.poll(shown).toEqual(['Ryudo', 'Millenia'])
  await page.getByLabel(/Hide spoilers/).uncheck()
  await expect.poll(shown).toEqual(['Ryudo', 'Millenia'])
  await page.getByLabel(/Show everything/).check()
  await expect.poll(shown).toEqual(CHARACTERS)
  await page.getByLabel(/Hide spoilers/).check()
  await expect.poll(shown).toEqual(['Ryudo', 'Elena', 'Millenia', 'Roan'])

  // Late in the story, Roan's window gives way to King Roan's
  await openSave(page)
  await expect.poll(shown).toEqual(CHARACTERS.filter((c) => c !== 'Roan'))
  // with a portrait of his own, in his crown
  await expect(page.locator('fieldset[data-group="King Roan"] legend')).toHaveCSS(
    'background-image',
    /face-king-roan\.png/,
  )
  expect((await page.request.get('/ui/face-king-roan.png')).headers()['content-type']).toBe('image/png')
})

test('story progress: named in Metadata, editable with dangerous edits, and put back when they are off', async ({
  page,
}) => {
  await openSave(page)
  const story = page.locator('#story')
  await expect(story).toHaveText(/^A scene at .+ \(9A4C\)$/)
  await allowDangerous(page)
  // "Search story": every point the scripts set, in order, searchable like the locations
  await page.getByRole('button', { name: 'Search story' }).click()
  const dialog = page.getByRole('dialog', { name: 'Search story' })
  const rows = dialog.locator('#story-list button')
  await expect(rows).toHaveCount(388)
  await page.getByPlaceholder(/Search by event/).fill('elena joined carbo')
  await rows.filter({ visible: true }).first().click()
  await expect(dialog).toBeHidden()
  await expect(story).toHaveText('Elena joined the party at CARBO VILLAGE (3200)')
  // It is set in the village and in the inn, where the fixture already is: no offer to move
  const move = page.getByRole('dialog', { name: 'Move there too?' })
  await expect(move).toBeHidden()
  const download = async () => {
    const event = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download edited save' }).click()
    return readFile(await (await event).path())
  }
  // Big endian
  expect([...(await download()).subarray(0xebc, 0xebe)]).toEqual([0x32, 0x00])
  const room = page.locator('#location')
  await expect(room).toHaveText('CARBO INN, Carbo Village')
  // Elsewhere, picking a point offers its rooms; one moves the save there
  await page.getByRole('button', { name: 'Search story' }).click()
  await page.getByPlaceholder(/Search by event/).fill('(9A4C)')
  await rows.filter({ visible: true }).first().click()
  await expect(move).toBeVisible()
  await move
    .getByRole('button', { name: /^Go to / })
    .first()
    .click()
  await expect(move).toBeHidden()
  await expect(room).not.toHaveText('CARBO INN, Carbo Village')
  // Off: back as loaded
  await page.getByLabel(/Allow dangerous edits/).uncheck()
  await expect(story).toHaveText(/\(9A4C\)$/)
  await expect(room).toHaveText('CARBO INN, Carbo Village')
  expect([...(await download()).subarray(0xebc, 0xebe)]).toEqual([0x9a, 0x4c])
})

test('the options are remembered until a week after the last visit', async ({ page, context }) => {
  const options = ['Show everything', 'Hide spoilers', 'Allow dangerous edits', 'Game rules']
  const ticked = () => Promise.all(options.map((name) => page.getByLabel(name).isChecked()))
  const daysLeft = async () => {
    const cookie = (await context.cookies()).find(({ name }) => name === 'options')
    return ((cookie?.expires ?? 0) - Date.now() / 1000) / 86400
  }
  await openSave(page)
  expect(await ticked()).toEqual([false, true, false, true])
  await page.getByLabel('Show everything').check()
  await page.getByLabel('Hide spoilers').uncheck()
  await liftRules(page)
  // As if last here six days ago: still as left, and the week starts again
  const [cookie] = await context.cookies()
  await context.addCookies([{ ...cookie, expires: Date.now() / 1000 + 86400 }])
  expect(await daysLeft()).toBeLessThan(1.1)
  await page.goto('/')
  await openSave(page)
  expect(await ticked()).toEqual([true, false, true, false])
  await expect(page.getByLabel('X', { exact: true })).toBeVisible()
  expect(await daysLeft()).toBeGreaterThan(6.9)
  // So is the warning
  await page.getByLabel('Allow dangerous edits').uncheck()
  await page.getByLabel('Allow dangerous edits').check()
  await expect(page.getByRole('dialog', { name: 'Dangerous edits' })).toBeHidden()
  // Lapsed
  await context.clearCookies()
  await page.goto('/')
  await openSave(page)
  expect(await ticked()).toEqual([false, true, false, true])
  await allowDangerous(page)
})

test('location is named in Metadata, and moved with dangerous edits', async ({ page }) => {
  await openSave(page)
  const location = page.locator('fieldset[data-group="Metadata"]')
  const place = location.locator('#location')
  await expect(place).toHaveText('CARBO INN, Carbo Village')
  const search = location.getByRole('button', { name: 'Search locations' })
  const x = location.getByLabel('X', { exact: true })
  await expect(search).toBeHidden()
  await expect(x).toBeHidden()
  await allowDangerous(page)
  await expect(search).toBeVisible()
  const name = page.getByLabel('Save Point Name')
  // The player position (floats) is there too, on one line, and goes back as loaded when it's unticked
  const boxes = await Promise.all(
    ['X', 'Y', 'Z'].map((axis) => location.getByLabel(axis, { exact: true }).boundingBox()),
  )
  expect(new Set(boxes.map((box) => box?.y)).size).toBe(1)
  await x.fill('-12.5')
  expect(await x.evaluate((e: HTMLInputElement) => e.validity.valid)).toBe(true)
  await page.getByLabel(/Allow dangerous edits/).uncheck()
  await expect(search).toBeHidden()
  await expect(x).toBeHidden()
  // The warning has been read, so it doesn't come back
  await page.getByLabel(/Allow dangerous edits/).check()
  await expect(page.getByRole('dialog', { name: 'Dangerous edits' })).toBeHidden()
  await expect(x).toHaveValue('0')
  await expect(page.getByRole('button', { name: 'Download edited save' })).not.toHaveClass(/changed/)
  // "Search locations" opens a centred box: every room, filtered by every word typed; picking one moves there,
  // and the name follows
  await location.getByRole('button', { name: 'Search locations' }).click()
  const dialog = page.getByRole('dialog', { name: 'Search locations' })
  await expect(dialog).toBeVisible()
  const rows = dialog.locator('#location-list button')
  expect(await rows.count()).toBeGreaterThan(250)
  await expect(dialog.locator('[aria-current="true"]')).toHaveText('CARBO INN, Carbo Village (32:16, 0x20:0x10)')
  // No scrollbar: the game's arrows say there is more below, then above too, then neither once the list fits
  const arrows = dialog
  await expect(arrows).toHaveClass(/more-below/)
  await expect(arrows).not.toHaveClass(/more-above/)
  await dialog.locator('#location-list').evaluate((e) => e.scrollBy(0, 300))
  await expect(arrows).toHaveClass(/more-above/)
  // Each row shows where picking it puts the player: the save point (VMU icon), else the entrance, else nowhere
  await expect(rows.filter({ hasText: '0xA4:0xF4' })).toHaveClass(/save-point/)
  await expect(rows.filter({ hasText: '0x20:0x10' })).toHaveClass(/entrance/)
  await expect(rows.filter({ hasText: '0x10:0x00' })).not.toHaveClass(/save-point|entrance/)
  await page.getByPlaceholder(/Search by name/).fill('save point chaos')
  await expect(rows.filter({ visible: true })).toHaveCount(4)
  await page.getByPlaceholder(/Search by name/).fill('granas church')
  await expect(arrows).not.toHaveClass(/more-(above|below)/)
  await expect(rows.filter({ visible: true })).toHaveCount(1)
  await rows.filter({ visible: true }).click()
  await expect(dialog).toBeHidden()
  await expect(place).toHaveText('CARBO, CHURCH OF GRANAS, Carbo Village')
  await expect(name).toHaveValue('CARBO, CHURCH OF GRANAS')
  // Enter picks the first match; Esc closes without picking
  await location.getByRole('button', { name: 'Search locations' }).click()
  await page.getByPlaceholder(/Search by name/).fill('0xA4 0xF4')
  await page.keyboard.press('Enter')
  await expect(place).toHaveText('NEW VALMAR, ROOM OF CHAOS')
  await location.getByRole('button', { name: 'Search locations' }).click()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(place).toHaveText('NEW VALMAR, ROOM OF CHAOS')
  // The save point name follows the room, as the game would have written it
  await expect(name).toHaveValue('NEW VALMAR, ROOM OF CHAOS')
  await expect(x).toHaveValue('-2600')
  const event = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download edited save' }).click()
  const out = await readFile(await (await event).path())
  expect([out[0xeb9], out[0xeb8]]).toEqual([0xa4, 0xf4])
  // and the player stands at that room's save point
  const view = new DataView(out.buffer, out.byteOffset)
  expect([0, 4, 8].map((i) => view.getFloat32(0x2e0 + i, true))).toEqual([-2600, 100, 600])
})

test('with game limits on, stats follow the level, keeping what Seeds added', async ({ page }) => {
  // Ryudo as the game has him at 24, but for a Seed of Life (+10 max HP) and a Seed of Power (+3 Strength), at full HP
  const save = vms((v) => {
    const at = 0x308
    v.setUint8(at + 0x12, 24)
    v.setUint32(at + 0x14, 6385, true)
    v.setUint32(at + 0x18, 869, true)
    v.setUint8(at + 0x4c, 3)
    v.setUint16(at + 0x1c, 935, true)
    v.setUint16(at + 0x1e, 935, true)
    ;[144, 124, 92, 81, 100, 99].forEach((n, j) => {
      v.setUint16(at + 0x28 + 2 * j, n, true)
    })
  })
  await openSave(page, save)
  const ryudo = page.locator('fieldset[data-group="Ryudo"]')
  const level = ryudo.getByLabel('Level', { exact: true })
  const hp = ryudo.getByLabel('HP', { exact: true })
  const maxHp = ryudo.getByLabel('Max HP')
  const strength = ryudo.getByLabel('Strength')
  // 99 is 5500 HP and 360 Strength from levels alone
  await level.fill('99')
  await expect(maxHp).toHaveValue('5510')
  await expect(strength).toHaveValue('363')
  await expect(hp).toHaveValue('935')
  // Down: current HP no higher than the new max. By EXP too
  await ryudo.getByLabel('EXP', { exact: true }).fill('0')
  await expect(level).toHaveValue('1')
  await expect(maxHp).toHaveValue('310')
  await expect(strength).toHaveValue('88')
  await expect(hp).toHaveValue('310')
  // Back: exactly as loaded
  await level.fill('24')
  await expect(maxHp).toHaveValue('935')
  await expect(strength).toHaveValue('144')
  await expect(hp).toHaveValue('935')
  // A stat typed since is kept on top as well
  await strength.fill('150')
  await level.fill('99')
  await expect(strength).toHaveValue('369')
  // Without game limits the level is just a number
  await liftRules(page)
  await level.fill('24')
  await expect(strength).toHaveValue('369')
})

test('Max puts a window at the game limits, through the same checks as typing', async ({ page }) => {
  await openSave(page)
  const ryudo = page.locator('fieldset[data-group="Ryudo"]')
  await ryudo.getByRole('button', { name: 'Max Ryudo' }).click()
  await expect(ryudo.getByLabel('Level', { exact: true })).toHaveValue('99')
  await expect(ryudo.getByLabel('Max HP')).toHaveValue('9999')
  await expect(ryudo.getByLabel('Strength')).toHaveValue('999')
  // EXP follows the level, as typing it would
  await expect(ryudo.getByLabel('Remaining EXP')).toHaveValue('0')
  await expect(ryudo).toHaveClass(/changed/)
  // Eggs: every egg owned, and each egg's spells at Lv 5, from the egg's own row
  const eggs = page.locator('fieldset[data-group="Eggs"]')
  await eggs.getByRole('button', { name: 'Max Eggs' }).click()
  await expect(eggs.getByRole('checkbox', { name: 'Holy Egg', exact: true })).toBeChecked()
  await eggs.getByRole('button', { name: 'Holy Egg magic' }).click()
  await expect(page.getByRole('dialog', { name: 'Holy Egg magic' }).getByLabel('Holy Egg 1 level')).toHaveValue('5')
  await page.keyboard.press('Escape')
  // Currency: the game's caps. Item windows have no Max
  const currency = page.locator('fieldset[data-group="Currency"]')
  await currency.getByRole('button', { name: 'Max Currency' }).click()
  await expect(currency.getByLabel('Gold')).toHaveValue('9999999')
  await expect(currency.getByLabel('Magic Coins')).toHaveValue('99999')
  await expect(page.getByRole('button', { name: 'Max Consumables' })).toHaveCount(0)
  const event = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download edited save' }).click()
  const out = await readFile(await (await event).path())
  expect(out[0x308 + 0x12]).toBe(99)
  expect(out[0xd71]).toBe(1)
  expect(new DataView(out.buffer, out.byteOffset).getUint32(0x2c0, true)).toBe(9_999_999)
})

test('Saves opens a save shipped with the site', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Saves', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Example saves' })
  const rows = dialog.locator('#saves-list button:visible')
  await dialog.getByPlaceholder('Search saves').fill('garmia')
  await expect(rows).toHaveCount(3)
  await page.keyboard.press('Enter')
  await expect(dialog).toBeHidden()
  await expect(page.locator('#name')).toHaveValue('GARMIA TOWER, 3RD FLOOR')
  // More info: the location and money of each save
  await page.getByRole('link', { name: 'Saves', exact: true }).click()
  await expect(dialog.getByText('(40:49, 0x28:0x31)').first()).toBeHidden()
  await dialog.getByLabel('More info').check()
  await expect(dialog.getByText('(40:49, 0x28:0x31)').first()).toBeVisible()
  await expect(dialog.getByText('593').first()).toBeVisible()
  await dialog.getByRole('button', { name: 'Close' }).click()
  // Asked for a new tab, it's the page
  const tab = page.context().waitForEvent('page')
  await page.getByRole('link', { name: 'Saves', exact: true }).click({ modifiers: ['ControlOrMeta'] })
  await expect(await tab).toHaveURL(/\/saves$/)
  await expect(dialog).toBeHidden()
})

test('/saves works without script: a save downloads as the game wrote it', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL })
  const page = await context.newPage()
  await page.goto('/')
  await page.getByRole('link', { name: 'Saves', exact: true }).click()
  await expect(page).toHaveTitle(/^Grandia II Save Files/)
  await expect(page.getByText('Spoilers:')).toBeVisible()
  const rows = page.locator('section li:visible')
  await expect(page.getByRole('radio', { name: 'Important saves' })).toBeChecked()
  await page.getByRole('radio', { name: 'All saves' }).check()
  const all = await rows.count()
  await page.getByRole('radio', { name: 'First save of each area' }).check()
  await expect(rows).toHaveCount(await page.locator('section').count())
  await page.getByRole('radio', { name: 'Important saves' }).check()
  await expect(page.locator('section li.important:visible')).toHaveCount(await rows.count())
  expect(await rows.count()).toBeLessThan(all)
  await expect(page.getByRole('heading', { name: 'Witt Forest' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Garmia Tower' })).toBeHidden() // none there
  const link = page.getByRole('link', { name: "Download Before Valmar's Eye, save 62" })
  const name = (await link.getAttribute('download')) ?? ''
  const res = await page.request.get((await link.getAttribute('href')) ?? '')
  expect(await res.body()).toEqual(await readFile(`save-history/${name}`))
  await context.close()
})

test('Open in editor on /saves opens that save', async ({ page }) => {
  await page.goto('/saves')
  await page.getByRole('link', { name: "Open in editor: Before Valmar's Eye, save 62" }).click()
  await expect(page.locator('#status')).toHaveText(/^Loaded GRANDIA2_000_000062_/)
  await expect(page.locator('fieldset[data-group="Ryudo"]').getByLabel('Level', { exact: true })).toHaveValue('23')
})

test('/patch shows the macOS or the Linux guide, starting with the one for this computer', async ({
  page,
  browser,
}) => {
  await page.goto('/patch')
  const mac = page.getByRole('radio', { name: 'macOS' })
  const linux = page.getByRole('radio', { name: 'Linux' })
  await expect(mac).toBeChecked()
  await expect(page.getByText('CX_GRAPHICS_BACKEND=dxmt')).toBeVisible()
  await expect(page.getByText('Not tried on Linux yet')).toBeHidden()
  await linux.click()
  await expect(page.getByText('CX_GRAPHICS_BACKEND=dxmt')).toBeHidden()
  await expect(page.getByText('On a Steam Deck')).toBeVisible()
  await linux.press('ArrowLeft')
  await expect(mac).toBeChecked()
  const other = await browser.newPage({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0' })
  await other.goto('/patch')
  await expect(other.getByRole('radio', { name: 'Linux' })).toBeChecked()
  await other.close()
})

test('/patch refuses any file but the grandia2.exe it is for, and patches that one', async ({ page }) => {
  await page.goto('/patch')
  const drop = page.locator('#file')
  const status = page.locator('#status')
  const download = page.getByRole('link', { name: 'Download grandia2-patched.exe' })
  await drop.setInputFiles({ name: 'other.exe', mimeType: '', buffer: Buffer.alloc(10) })
  await expect(status).toContainText('it is 10 bytes, not 3,198,464')
  // The right size, but not the right file: the hash says so
  await drop.setInputFiles({ name: 'grandia2.exe', mimeType: '', buffer: Buffer.alloc(SIZE) })
  await expect(status).toContainText(/Its SHA-256 is [0-9a-f]{64}$/)
  await expect(download).toBeHidden()
  // The game's own, which isn't in the repository
  if (!existsSync(GAME_EXE)) return
  await drop.setInputFiles(GAME_EXE)
  await expect(status).toContainText('it can be patched')
  const saved = page.waitForEvent('download')
  await download.click()
  const path = await (await saved).path()
  expect(
    createHash('sha256')
      .update(await readFile(path))
      .digest('hex'),
  ).toBe(PATCHED)
  await drop.setInputFiles(path)
  await expect(status).toContainText('already patched')
  await expect(download).toBeHidden()
})

// tests/damaged.test.ts has the many random ones; these are what only the page can get wrong
test('a damaged save opens with its problems listed, every window works, and it only downloads once fixed', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  const issues = page.getByRole('button', { name: /^Issues/ })
  const changes = page.getByRole('button', { name: /^Changes/ })
  const status = page.locator('#status')
  // All the game data after the marker and name, as the worst a file can hold
  for (const byte of [0x00, 0x7f, 0xff]) {
    const name = `ALL-${byte}.VMS`
    await openSave(page, (v) => new Uint8Array(v.buffer).fill(byte, 0x2b4, 0x1104), name)
    await expect(status).toContainText(`Loaded ${name}`)
    await expect(changes).toBeHidden()
    await expect(issues).toBeVisible()
    // Every window's pickers and buttons, opened and closed
    await page.evaluate(async () => {
      for (const button of document.querySelectorAll<HTMLButtonElement>('#editor fieldset button:not(.spin-step)')) {
        button.click()
        await new Promise((drawn) => setTimeout(drawn))
        for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) dialog.close()
      }
    })
    await page.evaluate(() => document.querySelector<HTMLButtonElement>('#reset')?.click())
    await expect(changes).toBeHidden()
  }
  expect(errors).toEqual([])

  // A position that isn't a number: an empty box, which is a problem but not a change, and blocks the download
  await openSave(page, (v) => v.setFloat32(0x2e0, Number.NaN, true), 'NAN.VMS')
  await expect(status).toContainText('Loaded NAN.VMS')
  await expect(changes).toBeHidden()
  await expect(issues).toHaveText('Issues (1)')
  let downloads = 0
  page.on('download', () => downloads++)
  await page.getByRole('button', { name: 'Download edited save' }).click()
  await allowDangerous(page)
  expect(downloads).toBe(0)
  await page.getByLabel('X', { exact: true }).fill('12.5')
  await expect(issues).toBeHidden()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download edited save' }).click()
  const saved = await readFile(await (await download).path())
  expect(saved.readFloatLE(0x2e0)).toBe(12.5)
  expect(errors).toEqual([])
})

test('a file it refuses says why, and a good one still opens after it', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  const status = page.locator('#status')
  for (const [name, bytes, reason] of [
    ['EMPTY.VMS', new Uint8Array(), /Not a Dreamcast save file/],
    ['HALF.VMS', vms().slice(0, 2000), /cut short/],
    ['HALF.DCI', dci(vms()).slice(0, 2000), /cut short/],
    ['CARD.BIN', emptyVmu(), /no Grandia II save on it/],
  ] as const) {
    await openSave(page, bytes, name)
    await expect(status).toContainText(reason)
    await expect(page.locator('#editor')).toBeHidden()
    await openSave(page, vms(), 'GOOD.VMS')
    await expect(status).toContainText('Loaded GOOD.VMS')
    await expect(page.locator('#editor')).toBeVisible()
  }
  expect(errors).toEqual([])
})

test('notes signs of an edited save, sparing spoilers, and still downloads it', async ({ page }) => {
  await page.goto('/')
  const note = page.locator('#unusual')
  // At the first story point: Ryudo alone, with his EXP and Tio's (0x4CC) not fitting their level
  const save = vms((v) => {
    v.setUint16(0xebc, 10320)
    v.setUint32(0x31c, 5000, true)
    v.setUint32(0x4cc, 5000, true)
  })
  await openSave(page, save, 'EDITED.VMS')
  await expect(note.locator('summary')).toHaveText(/^This save looks edited \(\d+\)$/)
  await expect(note.locator('ul')).toBeHidden()
  // Its own text shows with the bitmap text on, whose canvas would draw the closed list
  await page.evaluate(() => document.querySelector<HTMLInputElement>('#pixel-text:not(:checked)')?.click())
  await expect(page.locator('html')).toHaveClass(/bitmap-text/)
  await expect(note.locator('summary')).not.toHaveCSS('-webkit-text-fill-color', 'rgba(0, 0, 0, 0)')
  await note.locator('summary').click()
  await expect(note.locator('ul')).toContainText("Ryudo: Level and EXP don't match")
  await expect(note.locator('ul')).not.toContainText('Tio')
  await page.getByLabel('Hide spoilers').uncheck()
  await expect(note.locator('ul')).toContainText("Tio: Level and EXP don't match")

  // A genuine one, from the site's own, takes the note away; so does a file that's refused
  const real = readdirSync('save-history').filter((f) => f.endsWith('.VMS'))[0]
  await openSave(page, await readFile(`save-history/${real}`), 'REAL.VMS')
  await expect(page.locator('#status')).toContainText('Loaded REAL.VMS')
  await expect(note).toBeHidden()
  await openSave(page, save, 'EDITED.VMS')
  await expect(note).toBeVisible()
  await openSave(page, new Uint8Array(), 'EMPTY.VMS')
  await expect(page.locator('#status')).toContainText('Not a Dreamcast save file')
  await expect(note).toBeHidden()

  // Only a note: with nothing under Issues, it downloads. Here an equipped skill nobody learned
  await openSave(page, (v) => v.setUint8(0x355, 0xae7 - 0xab4), 'SKILL.VMS')
  await expect(note).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download edited save' }).click()
  await download
})

test('short windows share a cell, in the same order', async ({ page }) => {
  await openSave(page)
  const at = async (group: string) =>
    (await page.locator(`fieldset[data-group="${group}"]`).boundingBox()) as { x: number; y: number; height: number }
  const [metadata, currency, ryudo] = [await at('Metadata'), await at('Currency'), await at('Ryudo')]
  expect(currency.x).toBe(metadata.x)
  expect(ryudo.y).toBe(metadata.y)
  expect(ryudo.x).toBeGreaterThan(metadata.x)
  // As far under as one row of cells is under the next
  const gap = currency.y - metadata.y - metadata.height
  expect(gap).toBeGreaterThan(0)
  expect(gap).toBeLessThan(50)
  const groups = page.locator('#editor fieldset')
  expect((await groups.evaluateAll((all) => all.map((f) => (f as HTMLElement).dataset.group))).slice(-9)).toEqual([
    'Consumables',
    'Weapons',
    'Armor',
    'Headgear',
    'Footwear',
    'Accessories',
    'Valuables',
    'Books',
    'Eggs',
  ])
})

test('Pickups lists what the save has collected and missed, sparing places not reached, and picks up the rest', async ({
  page,
}) => {
  // Two of Witt Forest Path's four, and one of the Black Forest 1's one
  const save = vms((v) => {
    v.setUint8(0x1004, 0x60)
    v.setUint8(0x1005, 0x10)
  })
  await openSave(page, save, 'PICKUPS.VMS')
  await page.getByRole('button', { name: 'Pickups (3 of 375)' }).click()
  const list = page.locator('#pickups-list')
  // Its cell of the sheet and no more, or the next row's picture shows under it
  await expect(list.locator('.item-icon').first()).toHaveCSS('height', '26px')
  await expect(list.locator('h3')).toHaveText(['WITT FOREST PATH2 of 4', 'THE BLACK FOREST 11 of 1'])
  await expect(list.locator('li').first()).toHaveText('Wound Salve')
  await expect(list.getByRole('checkbox').first()).toBeChecked()
  await expect(list.getByRole('checkbox').first()).toBeDisabled()
  await expect(list.locator('li.missing')).toHaveText(['Blizzard Charm', "Wound SalveHand GrenadeYomi's Elixir"])
  await expect(list).toContainText('Places not reached yet, hidden as spoilers: 59')
  await page.getByLabel('Missing only').check()
  await expect(list.locator('h3')).toHaveCount(1)
  await expect(list.locator('li')).toHaveCount(2)

  // Picking up: the row stays, the counts follow, and Changes has it with what it gave
  const chest = list.getByRole('checkbox', { name: "Wound Salve, Hand Grenade, Yomi's Elixir" })
  await chest.check()
  await expect(list.locator('h3')).toHaveText('WITT FOREST PATH3 of 4')
  await chest.uncheck()
  await expect(page.locator('#changes')).toBeHidden()
  await list.getByRole('button', { name: 'Pick up all: WITT FOREST PATH' }).click()
  await expect(list).toBeFocused()
  await expect(list.locator('h3')).toHaveText('WITT FOREST PATH4 of 4')
  await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(2)
  await page.locator('#pickups-dialog .picker-close').click()
  // One the item windows only show with Show everything
  await page.getByLabel('Show everything').check()
  await expect(page.getByLabel('Hand Grenade', { exact: true })).toHaveValue('1')
  await page.getByRole('button', { name: 'Changes (6)' }).click()
  await page.getByRole('button', { name: 'Reset Blizzard Charm (WITT FOREST PATH)' }).click()
  await expect(page.locator('#changes-list li').last()).toContainText('(WITT FOREST PATH): Missing -> Collected')
  await page.locator('#changes-dialog .picker-close').click()
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#download').click()])
  const bytes = await readFile(await download.path())
  expect(bytes[0x1004]).toBe(0x68)
  await page.locator('#reset').click()
  await expect(page.locator('#changes')).toBeHidden()

  // Every place with spoilers on show, and another save's own counts
  await page.getByLabel('Hide spoilers').uncheck()
  await page.getByRole('button', { name: 'Pickups (3 of 375)' }).click()
  await expect(list.locator('h3')).toHaveCount(60)
  await expect(list).not.toContainText('hidden as spoilers')
  await page.locator('#pickups-dialog .picker-close').click()
  await openSave(page, vms(), 'NONE.VMS')
  await expect(page.getByRole('button', { name: 'Pickups (0 of 375)' })).toBeVisible()
})

test("Saves shows each save's own party", async ({ page }) => {
  await page.goto('/')
  await page.locator('#saves').click()
  await page.getByLabel('More info').check()
  // The oldest is Ryudo alone; Elena travels with him at #5, before the story point she joins at
  const rows = page.locator('#saves-list .saves-row')
  const heads = (row: number) =>
    rows
      .nth(row)
      .locator('.party-icon')
      .evaluateAll((l) => l.map((h) => h.getAttribute('title')))
  expect(await heads(-1)).toEqual(['Ryudo'])
  expect(await heads(-5)).toEqual(['Ryudo', 'Elena'])
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true })

  // Rows whose contents stick out of them, and how far the page scrolls sideways
  const tooWide = (page: Page) =>
    page.evaluate(() => [
      ...[...document.querySelectorAll<HTMLElement>('fieldset label')]
        .filter((l) => l.offsetWidth && l.scrollWidth > l.clientWidth + 1)
        .map((l) => l.textContent),
      ...(document.documentElement.scrollWidth > 360 ? [`page ${document.documentElement.scrollWidth}`] : []),
    ])

  test('the editor fits, its buttons are big enough to tap, and Jump to goes to a window', async ({ page }) => {
    // The maps have the same bar in their list's window, on one line
    await page.goto('/maps')
    await page.getByRole('button', { name: 'Rooms' }).click()
    await expect(page.locator('#corner > *')).toHaveText(['Editor', 'Saves', 'Maps'])
    const tops = await page.locator('#corner > *').evaluateAll((all) => all.map((a) => a.getBoundingClientRect().top))
    expect(new Set(tops).size).toBe(1)
    for (const path of ['/saves', '/patch', '/']) {
      await page.goto(path)
      await expect(page.locator('#corner > *')).toHaveCount(path === '/' ? 7 : 4)
      await expect(page.locator('#corner [aria-current]')).toHaveText(
        { '/': 'Editor', '/saves': 'Saves', '/patch': 'Patch' }[path] ?? '',
      )
      for (const item of await page.locator('#corner > *').all()) await expect(item).toBeInViewport({ ratio: 1 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(360)
    }
    await openSave(page)
    // The bar is on one line, and the options say what they do
    await expect(page.locator('#download')).toHaveText('Download')
    await expect(page.locator('#status')).toBeInViewport()
    expect((await page.locator('.toolbar').boundingBox())?.height).toBeLessThan(100)
    expect(
      await page
        .locator('#hide-spoilers ~ span')
        .evaluate((name) => getComputedStyle(name, '::after').content.includes("Hide characters you haven't met yet")),
    ).toBe(true)
    expect(await tooWide(page)).toEqual([])
    const plus = await page.locator('fieldset[data-group="Ryudo"] .spin-step.up').first().boundingBox()
    expect(plus?.width).toBeGreaterThanOrEqual(40)
    expect(plus?.height).toBeGreaterThanOrEqual(36)
    await page.getByLabel('Jump to').selectOption('Eggs')
    await expect(page.locator('fieldset[data-group="Eggs"] legend')).toBeInViewport()
    // A window hidden as a spoiler isn't listed
    await expect(page.getByLabel('Jump to').locator('option[value="Location"]')).toHaveCount(0)
  })

  test('rows in the windows keep apart', async ({ page }) => {
    await page.goto('/')
    await openSave(page)
    // Each row starts where the one before ends, or below
    const overlapping = (list: string) =>
      page
        .locator(list)
        .evaluate((el) =>
          [...el.children].filter((row) => row.scrollHeight > row.clientHeight + 1).map((row) => row.textContent),
        )
    await page.locator('fieldset[data-group="Ryudo"] .equip-open').tap()
    expect(await overlapping('#equip-list')).toEqual([])
    await page.locator('#equip-dialog .picker-close').tap()
    await page.locator('fieldset[data-group="Eggs"] .row-open').first().tap()
    expect(await overlapping('#slots-list')).toEqual([])
    await page.locator('#slots-dialog .picker-close').tap()
    await page.locator('#saves').tap()
    expect(await overlapping('#saves-list')).toEqual([])
    expect(await page.locator('#saves-dialog').evaluate((d) => d.getBoundingClientRect().right)).toBeLessThanOrEqual(
      360,
    )
  })
})

test('View location shows the room in 3D, with the player and what has been collected', async ({ page }) => {
  // In Inor Mountains 1, with the first of its items (0x100A 0x10, the Poison Antidote) collected
  await openSave(page, (v) => {
    v.setUint8(0xeb9, 0x2c)
    v.setUint8(0xeb8, 0)
    v.setUint8(0x100a, 0x10)
  })
  const asked: string[] = []
  page.on('request', (r) => asked.push(r.url()))
  await page.getByRole('button', { name: 'View location' }).click()
  const dialog = page.getByRole('dialog', { name: 'View location' })
  const room = page.frameLocator('#location-view-dialog iframe')
  await expect(room.locator('#name')).toHaveText('INOR MOUNTAINS 1')
  await expect(room.locator('#status')).toBeEmpty()
  await expect(room.locator('#rooms')).toBeHidden()
  await expect(room.locator('#marks s')).toHaveText(['Poison Antidote'])
  await expect(room.locator('#marks .label.pickup:not(.taken)').first()).toHaveText('Muscle Mushroom')
  await expect(room.locator('#marks .label.you')).toHaveText('You are here')
  // Nothing of the save goes to the server
  expect(asked.map((u) => new URL(u).search).filter(Boolean)).toEqual(['?lang=en'])
  // Its exits lead on, where the player isn't
  await room.locator('#marks a', { hasText: 'To INOR MOUNTAINS 2' }).click()
  await expect(room.locator('#name')).toHaveText('INOR MOUNTAINS 2')
  await expect(room.locator('#marks .label.you')).toHaveCount(0)
  // Esc closes it from inside the frame too, and it opens afresh where the save now is
  await expect(room.locator('#status')).toBeEmpty()
  await room.locator('#view').press('Escape')
  await expect(dialog).toBeHidden()
  await allowDangerous(page)
  await page.getByRole('button', { name: 'Search locations' }).click()
  await page.getByPlaceholder(/Search by name/).fill('0x2C:0x10')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'View location' }).click()
  await expect(room.locator('#name')).toHaveText('INOR MOUNTAINS 2')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toBeHidden()

  // In the editor's language
  await page.goto('/?lang=fr')
  await openSave(page)
  await page.getByRole('button', { name: 'Voir le lieu' }).click()
  await expect(room.locator('#marks .label.you')).toHaveText('Vous êtes ici')
  await expect(room.getByRole('button', { name: 'Réinitialiser' })).toBeVisible()
})

test('/maps shows what the last save opened has collected, once asked to', async ({ page, context }) => {
  await page.goto('/maps#2C00')
  const box = page.getByRole('checkbox', { name: /^Items collected/ })
  await expect(page.locator('#name')).toHaveText('INOR MOUNTAINS 1')
  await expect(box).toBeHidden()

  // Opened in another tab, as Maps may be. In Inor Mountains 1, with the Poison Antidote collected
  const editor = await context.newPage()
  await openSave(editor, (v) => {
    v.setUint8(0xeb9, 0x2c)
    v.setUint8(0xeb8, 0)
    v.setUint8(0x100a, 0x10)
  })
  await expect(box).toBeVisible()
  await expect(box).not.toBeChecked()
  await expect(box).toHaveAccessibleName(/^Items collected: CARBO INN, /)
  const taken = page.locator('#marks s')
  const link = page.locator('#rooms-list a[href="#2C00"]')
  await expect(taken).toHaveCount(0)
  await expect(link).not.toHaveAttribute('data-count')

  // Ticking it goes to the save's room
  await page.goto('/maps#2010')
  await expect(page.locator('#name')).toHaveText('CARBO INN')
  await box.check()
  await expect(page.locator('#name')).toHaveText('INOR MOUNTAINS 1')
  await expect(taken).toHaveText(['Poison Antidote'])
  await expect(link).toHaveAttribute('data-count', '1/9')
  await expect(page.locator('#marks .label.you')).toHaveText('You are here')
  // The world map has nothing to collect
  await expect(page.locator('#rooms-list a[href="#1000"]')).not.toHaveAttribute('data-count')
  // The search doesn't take the counts for names
  await page.getByPlaceholder('Find a room').fill('1/9')
  await expect(page.locator('#none')).toBeVisible()
  await page.getByPlaceholder('Find a room').fill('')

  // Remembered, and nothing of the save sent
  const asked: string[] = []
  page.on('request', (r) => asked.push(`${r.method()} ${new URL(r.url()).search}`))
  await page.reload()
  await expect(taken).toHaveText(['Poison Antidote'])
  expect(new Set(asked)).toEqual(new Set(['GET ']))
  await box.uncheck()
  await expect(taken).toHaveCount(0)
  await expect(page.locator('#marks .label.you')).toHaveCount(0)
  await expect(link).not.toHaveAttribute('data-count')
})

test('/maps flies through a room, and its exits lead to the next', async ({ page }) => {
  await page.goto('/maps#2010')
  await expect(page.locator('#name')).toHaveText('CARBO INN')
  await expect(page.locator('#status')).toBeEmpty()
  const canvas = page.locator('#view')
  // Something is drawn: the picture isn't all one colour
  const colours = () =>
    canvas.evaluate((c: HTMLCanvasElement) => {
      // In the frame it's drawn in, as WebGL's picture is gone after it
      return new Promise<number>((done) => {
        window.dispatchEvent(new HashChangeEvent('hashchange'))
        requestAnimationFrame(() => {
          const copy = new OffscreenCanvas(64, 64).getContext('2d') as OffscreenCanvasRenderingContext2D
          copy.drawImage(c, 0, 0, 64, 64)
          done(new Set(new Uint32Array(copy.getImageData(0, 0, 64, 64).data.buffer)).size)
        })
      })
    })
  expect(await colours()).toBeGreaterThan(100)

  // Moving is in the address, so the view can be linked to
  await expect.poll(() => page.evaluate(() => location.hash)).toContain(';')
  const before = await page.evaluate(() => location.hash)
  await canvas.focus()
  await page.keyboard.down('KeyW')
  await page.waitForTimeout(300)
  await page.keyboard.up('KeyW')
  await expect.poll(() => page.evaluate(() => location.hash)).not.toBe(before)
  await page.getByRole('button', { name: 'Reset view' }).click()
  await expect.poll(() => page.evaluate(() => location.hash)).toBe(before)

  // No name hides another or goes under a window, in a place with many
  await page.goto('/maps#2000')
  await expect(page.locator('#name')).toHaveText('CARBO VILLAGE')
  await expect(page.locator('#marks .label:visible')).toHaveCount(5)
  expect(
    await page.evaluate(() => {
      const boxes = [...document.querySelectorAll('#marks .label:not([hidden]), #rooms, #here')].map((l) => ({
        name: l.id || l.textContent,
        b: l.getBoundingClientRect(),
      }))
      return boxes.flatMap(({ name, b }, i) =>
        boxes
          .slice(0, i)
          // A pixel's grace: positions are rounded
          .filter(({ b: o }) => Math.min(b.right, o.right) - Math.max(b.left, o.left) > 1)
          .filter(({ b: o }) => Math.min(b.bottom, o.bottom) - Math.max(b.top, o.top) > 1)
          .map((o) => `${name} / ${o.name}`),
      )
    }),
  ).toEqual([])
  // Another room asked for just as the view is put in the address, a moment after it moved: before the page hears of it
  await page.evaluate(() => {
    const { setTimeout } = window
    let remember = () => {}
    window.setTimeout = ((f: () => void) => {
      remember = f
      return 0
    }) as typeof setTimeout
    document.getElementById('reset')?.click()
    window.setTimeout = setTimeout
    location.hash = '#2010'
    remember()
  })
  await expect(page.locator('#name')).toHaveText('CARBO INN')

  // Its one exit is under the controls until they're folded away
  await page.locator('#controls summary').click()
  // A drag turns the view wherever it starts, on a name too, which only a click follows
  const exit = page.locator('#marks').getByRole('link', { name: 'To CARBO VILLAGE' })
  await expect(exit).toBeVisible()
  const box = (await exit.boundingBox()) as { x: number; y: number }
  await page.mouse.move(box.x + 10, box.y + 10)
  await page.mouse.down()
  await page.mouse.move(box.x + 60, box.y + 10, { steps: 5 })
  await page.mouse.up()
  await expect.poll(() => page.evaluate(() => location.hash)).not.toBe(before)
  await expect(page.locator('#name')).toHaveText('CARBO INN')
  await exit.click()
  await expect(page.locator('#name')).toHaveText('CARBO VILLAGE')
  await expect(page.locator('#rooms li a[aria-current]')).toHaveText('CARBO VILLAGE')

  // The game's compass is only for following the game
  await expect(page.locator('#compass')).toBeHidden()

  // Out to the world map, a flat picture, and on from there
  await page.goto('/maps#2400')
  const marks = page.locator('#marks')
  await marks.getByRole('link', { name: 'To WORLD MAP' }).click()
  await expect(page.locator('#name')).toHaveText('WORLD MAP, NORTH SILESIA')
  await expect(page.locator('#status')).toBeEmpty()
  await expect(marks.locator('.label:visible')).toHaveCount(4)
  expect(await colours()).toBeGreaterThan(100)
  // There a drag slides it, the wheel zooms to the pointer, and nothing turns it: a place stays under the mouse
  const controls = page.locator('#controls summary')
  await controls.click()
  await expect(page.locator('#controls p:visible')).toHaveText(/Drag to move, wheel to zoom/)
  await controls.click()
  const tower = marks.locator('i.exit').nth(2)
  const middle = async () => {
    const b = (await tower.boundingBox()) as { x: number; y: number; width: number; height: number }
    return [b.x + b.width / 2, b.y + b.height / 2]
  }
  const near = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 3
  const [x, y] = await middle()
  await page.mouse.move(x, y)
  await page.mouse.wheel(0, -300)
  await expect.poll(() => page.evaluate(() => Number(location.hash.split(',')[1]))).toBeLessThan(1500)
  expect(near(await middle(), [x, y])).toBe(true)
  await page.mouse.down()
  await page.mouse.move(x + 60, y + 40, { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => near(await middle(), [x + 60, y + 40])).toBe(true)
  await expect.poll(() => page.evaluate(() => location.hash)).toMatch(/,0,-90$/)
  await page.getByRole('button', { name: 'Reset view' }).click()
  await marks.getByRole('link', { name: 'To GARMIA TOWER' }).click()
  await expect(page.locator('#name')).toHaveText('GARMIA TOWER')

  // An item's name has the game's description of it; a chest of several says which is which. Zooming puts it away
  await page.goto('/maps#D030')
  const tip = page.locator('#tooltip')
  const chest = marks.locator('.pickup', { hasText: 'Hand Grenade' })
  await chest.hover()
  await expect(tip).toHaveText(
    "Wound Salve: Restores 400 HP\nHand Grenade: Power: 300\nYomi's Elixir: Revives a fallen character",
  )
  await expect(tip).toBeVisible()
  await page.mouse.wheel(0, 50)
  await expect(tip).toBeHidden()
  await marks.locator('.pickup', { hasText: 'Blizzard Charm' }).hover()
  await expect(tip).toHaveText('Level 5 blizzard resistance')
  await expect(tip).toBeVisible()

  // The list has the game's arrows for a scrollbar, as the editor's do
  const rooms = page.locator('#rooms')
  const list = page.locator('#rooms-list')
  await list.evaluate((e) => e.scrollTo(0, 0))
  await expect(rooms).toHaveClass(/more-below/)
  await expect(rooms).not.toHaveClass(/more-above/)
  await list.evaluate((e) => e.scrollTo(0, 300))
  await expect(rooms).toHaveClass(/more-above/)

  await page.getByRole('searchbox').fill('durham depths')
  await expect(rooms).not.toHaveClass(/more-/)
  await expect(page.locator('#rooms-list a:visible')).toHaveText(['DURHAM CAVE DEPTHS'])
  await page.getByRole('searchbox').fill('nowhere')
  await expect(page.locator('#none')).toBeVisible()

  // The list folds away to its title, by a - that turns into a +
  const fold = page.getByRole('button', { name: 'Rooms' })
  const sign = () => fold.evaluate((b) => getComputedStyle(b, '::before').content)
  expect(await sign()).toBe('"-"')
  await fold.click()
  await expect(page.getByRole('searchbox')).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Grandia II maps' })).toBeVisible()
  expect(await sign()).toBe('"+"')
  await fold.click()
  await expect(page.getByRole('searchbox')).toBeVisible()
})
