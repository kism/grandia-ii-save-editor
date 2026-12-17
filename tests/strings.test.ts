import { expect, test } from 'vitest'
import { t } from '../src/strings'

test('t falls back to the English and fills placeholders, leaving unknown ones as written', () => {
  expect(t('Reset all')).toBe('Reset all')
  expect(t('Loaded {file}', { file: 'G.VMS' })).toBe('Loaded G.VMS')
  expect(t('{a} of {b}', { a: 1, b: 2 })).toBe('1 of 2')
  expect(t('Changes ({n})')).toBe('Changes ({n})')
})
