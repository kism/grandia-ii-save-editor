import { expect, test } from '@playwright/test'

// On the dev server, with what scripts/live-game.ts would say of a running game faked. The built site has none of it
test('/maps follows the running game, on the dev server only', async ({ page }) => {
  await page.goto('/maps')
  await expect(page.locator('#name')).not.toHaveText('Choose a room')
  await expect(page.getByText('Follow the game')).toHaveCount(0)

  // Each connection gets the next of these, then ends, and the page connects again
  const collected = Array.from({ length: 128 }, () => 0)
  const mushroom = collected.map((n, i) => (i === 6 ? 0x10 : n))
  const nowhere = [null, null, null]
  let now: unknown = null
  await page.route('**/__game', (route) =>
    route.fulfill({ contentType: 'text/event-stream', body: `retry: 50\ndata: ${JSON.stringify(now)}\n\n` }),
  )
  await page.goto('http://localhost:5173/maps#2010')
  await expect(page.locator('#name')).toHaveText('CARBO INN')
  const follow = page.getByRole('checkbox', { name: 'Follow the game' })
  await expect(follow).toBeHidden()

  // Found, but not followed until asked to
  now = { name: '', room: '2C00', at: [0, 300, 0], collected }
  await expect(follow).toBeVisible()
  // There's no turning with its camera without following it
  const lock = page.getByRole('checkbox', { name: "Turn with the game's camera" })
  await expect(lock).toBeDisabled()
  await expect(page.locator('#rooms-list a[href="#2C00"]')).toHaveAttribute('data-count', '0/9')
  await expect(page.locator('#name')).toHaveText('CARBO INN')
  await follow.check()
  await expect(page.locator('#name')).toHaveText('INOR MOUNTAINS 1')
  const you = page.locator('#marks .label.you')
  await expect(you).toHaveText('You are here')
  await expect(page.locator('#status')).toBeEmpty()

  // The view goes with the player, as the address says, by as much
  const x = () => Number(/;(-?\d+)/.exec(page.url())?.[1])
  await expect.poll(x).toBe(0)
  now = { name: '', room: '2C00', at: [250, 300, 0], collected }
  await expect.poll(x).toBe(250)
  // Turning with the game's camera, it goes around the player. Dragging only tilts it, down to straight overhead
  const [turn, tilt] = [3, 4].map((i) => () => Number(page.url().split(',')[i]))
  now = { name: '', room: '2C00', at: [250, 300, 0], collected, turn: Math.PI / 2 }
  await lock.check()
  await expect.poll(turn).toBe(90)
  expect(tilt()).toBe(-51.6)
  await expect.poll(x).toBeLessThan(-1000)
  await page.mouse.move(800, 100)
  await page.mouse.down()
  await page.mouse.move(900, 500, { steps: 5 })
  await page.mouse.up()
  await expect.poll(tilt).toBe(-90)
  // The address the room opened at is rounded, so within a few units
  expect(turn()).toBe(90)
  expect(Math.abs(x() - 250)).toBeLessThan(4)
  now = { name: '', room: '2C00', at: [250, 300, 0], collected, turn: 0 }
  await expect.poll(turn).toBe(0)
  expect(tilt()).toBe(-90)
  expect(Math.abs(x() - 250)).toBeLessThan(4)
  // Not followed, it's left as it is, and turns again after
  await follow.uncheck()
  await expect(lock).toBeDisabled()
  now = { name: '', room: '2C00', at: [250, 300, 0], collected, turn: Math.PI / 2 }
  await page.waitForTimeout(500)
  expect(turn()).toBe(0)
  await follow.check()
  await expect.poll(turn).toBe(90)
  now = { name: '', room: '2C00', at: [250, 300, 0], collected, turn: 0 }
  await expect.poll(turn).toBe(0)
  await lock.uncheck()
  // Two enemies, one gone after
  const enemies = [
    [250, 300, 0],
    [400, 300, 0],
  ]
  now = { name: '', room: '2C00', at: [250, 300, 0], collected, enemies }
  const dots = page.locator('#marks i.enemy:visible')
  await expect(dots).toHaveCount(2)
  // The one where the player is shows there
  const middle = async (dot: typeof you) => {
    const { x = 0, y = 0, width = 0, height = 0 } = (await dot.boundingBox()) ?? {}
    return [x + width / 2, y + height / 2].map(Math.round)
  }
  expect(await middle(dots.first())).toEqual(await middle(page.locator('#marks i.you')))
  now = { name: '', room: '2C00', at: [250, 300, 0], collected, enemies: enemies.slice(1) }
  await expect(dots).toHaveCount(1)
  // A battle has no position: the mark stays. An item picked up is struck through
  now = { name: '', room: '2C00', at: nowhere, collected }
  await expect(you).toBeVisible()
  now = { name: '', room: '2C00', at: [250, 300, 0], collected: mushroom }
  await expect(page.locator('#marks s')).toHaveCount(1)
  await expect.poll(x).toBe(250)

  // Through a door, and then somewhere else by hand, which stops it
  now = { name: '', room: '2C10', at: [0, 0, 0.5], collected: mushroom }
  await expect(page.locator('#name')).toHaveText('INOR MOUNTAINS 2')
  await page.locator('#rooms-list a[href="#2010"]').click()
  await expect(follow).not.toBeChecked()
  await expect(lock).toBeDisabled()
  await expect(page.locator('#name')).toHaveText('CARBO INN')

  // The compass, only while following: as the game has it, set to the third of three with the second left out
  const compass = page.getByRole('img', { name: /^Compass/ })
  now = { name: '', room: 'A010', at: [0, 300, 0], collected, compass: { set: 2, places: [0, null, 2] } }
  await page.locator('#rooms-list a[href="#A010"]').click()
  await expect(page.locator('#name')).toHaveText('BIRTHPLACE OF THE GODS, 1')
  await expect(page.locator('#marks .label.you')).toBeVisible()
  await expect(compass).toBeHidden()
  await follow.check()
  await expect(compass).toHaveAccessibleName('Compass, pointing to FORWARD')
  // Its name shows only for a moment
  await expect(compass.locator('#compass-name')).toBeVisible()
  await expect(compass.locator('#compass-name')).toBeHidden()
  await expect(compass.locator('.bead')).toHaveCount(2)
  now = { name: '', room: 'A010', at: [0, 300, 0], collected, compass: { set: 0, places: [0, null, 2] } }
  await expect(compass).toHaveAccessibleName('Compass, pointing to CYRUM KINGDOM, SOUTH')
  // Its green disc shrinks on the way there
  const disc = () => compass.locator('.disc').evaluate((e) => Number((e as HTMLElement).style.scale))
  await expect.poll(disc).toBeGreaterThan(0.5)
  now = { name: '', room: 'A010', at: [0, 300, 6000], collected, compass: { set: 0, places: [0, null, 2] } }
  await expect.poll(disc).toBeLessThan(0.2)
  // Looking north, it's straight down the screen, and so is Carbo's jewel, the town being drawn that way up
  const angle = (part: string) =>
    compass
      .locator(part)
      .evaluate((e) => Math.round((Number.parseFloat((e as HTMLElement).style.rotate) * 180) / Math.PI))
  expect(await angle('.arrow')).toBe(180)
  now = { name: '', room: '2000', at: [0, 0, 0], collected, compass: { set: 0, places: [0, 1, 2, 3] } }
  await expect(compass).toHaveAccessibleName('Compass, pointing to CARBO INN')
  await expect.poll(() => angle('.ring')).toBe(-180)
  await follow.uncheck()
  await expect(compass).toBeHidden()

  // The game closed
  now = null
  await expect(follow).toBeHidden()
  await expect(page.locator('#rooms-list a[href="#2C00"]')).not.toHaveAttribute('data-count')
})
