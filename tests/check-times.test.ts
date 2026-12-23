import { expect, it } from 'vitest'
import { type Snapshot, step, verdict } from '../scripts/check-times.ts'

const save = (at: number, play: number, loads = 0): Snapshot => ({ file: '', at, play, loads })

it('judges a step between saves by the clock, play time and load count', () => {
  const from = save(1000, 500, 3)
  expect(step(from, save(1100, 601, 3))).toBe('match')
  expect(step(from, save(9000, 520, 4))).toBe('break')
  expect(step(from, save(9000, 520, 3))).toContain('gap with no load')
  expect(step(from, save(1010, 600, 3))).toBe('0:01:30 more play than the clock allows')
  expect(step(from, save(900, 600, 3))).toBe('date goes back')
  expect(step(from, save(1100, 400, 4))).toBe('play time goes back')
  expect(step(from, save(1100, 600, 2))).toBe('load count goes back')
})

it('sums the steps up', () => {
  const matches = Array(19).fill('match')
  expect(verdict([...matches, 'break'])).toBe('Very likely')
  expect(verdict([...matches, 'odd', 'odd'])).toBe('Likely')
  expect(verdict([...matches, ...Array(9).fill('odd')])).toBe('Unlikely')
  expect(verdict([...matches, 'play time goes back'])).toMatch(/^No/)
  expect(verdict(Array(20).fill('break'))).toMatch(/^Can't tell/)
})
