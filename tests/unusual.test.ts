import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { openFile, openSave } from '../src/file'
import { load } from '../src/save'
import { unusual } from '../src/unusual'
import { vms } from './fixture'

const lines = (view: DataView) => unusual(view).map((u) => u.text)
const edited = (edit: (v: DataView) => void) => lines(load(vms(edit)))
const RYUDO = 0x308

describe('unusual', () => {
  it.each(readdirSync('save-history').filter((f) => /\.vms$/i.test(f)))('finds nothing in the genuine %s', (file) => {
    expect(lines(openSave(readFileSync(`save-history/${file}`)))).toEqual([])
  })

  it.skipIf(!existsSync('dump/vmu_save_A1.bin'))(
    'tells the edited save on the Dreamcast card from its original',
    () => {
      const raw = new Uint8Array(readFileSync('dump/vmu_save_A1.bin'))
      const on = (name: string) => lines(load(openFile(raw, name).vms))
      expect(on('GRANDIA2_001')).toEqual([])
      // The same run 5 minutes on, its gold up from 331 to 9,999,999
      expect(on('GRANDIA2_000')).toEqual([expect.stringContaining('exactly the most Gold')])
    },
  )

  // Other people's saves (CREDITS.md beside them): these nine are plainly edited (maxed
  // gold, books over 1, EXP to spare), and the rest look genuine
  const ONLINE = 'reference/online-saves/bucanero.com.ar'
  const EDITED = 'gran2jp2 gran2jp3 gran2us1 v29000 v42051 v48833 v53994 v75420 v81860'
  it('tells the edited online saves from the rest', () => {
    const found = readdirSync(ONLINE).filter(
      (f) => f.endsWith('.VMS') && lines(openSave(readFileSync(`${ONLINE}/${f}`))).length,
    )
    expect(found.sort()).toEqual(EDITED.split(' ').map((f) => `${f}.VMS`))
  })

  // One edit each, and just the line it should give. The fixture is at level 1, late in the story
  it.each<[string, (v: DataView) => void, string[]]>([
    ['nothing', () => {}, []],
    ['a made-up story point', (v) => v.setUint16(0xebc, 30001), ["Story: 30001 isn't a point the game sets"]],
    ['a room there is not', (v) => v.setUint8(0xeb8, 0xee), ['Location: The game has no such room in this area']],
    ['too much gold', (v) => v.setUint32(0x2c0, 10_000_000, true), ["Currency: over the game's maximum: Gold"]],
    [
      'maxed gold',
      (v) => v.setUint32(0x2c0, 9_999_999, true),
      ['Currency: exactly the most Gold there can be, very unlikely in normal play'],
    ],
    [
      'level 99 after one battle',
      (v) => {
        v.setUint32(0x2cc, 1, true)
        v.setUint32(RYUDO + 0x14, 2_500_000, true)
      },
      ["Ryudo: Level and EXP don't match", 'Ryudo: far too much EXP for 1 battles'],
    ],
    ['EXP without the level', (v) => v.setUint32(RYUDO + 0x14, 5000, true), ["Ryudo: Level and EXP don't match"]],
    ['a stat below its level', (v) => v.setUint16(RYUDO + 0x28, 1, true), ['Ryudo: too low for level 1: Strength']],
    ['extra skill slots', (v) => v.setUint8(RYUDO + 0x4c, 6), ['Ryudo: Level 1 has 1 skill slots']],
    [
      "gear he can't wear",
      (v) => v.setUint16(RYUDO + 0x40, 456, true), // Mareg's axe
      [expect.stringMatching(/^Ryudo: can't equip \w/)],
    ],
    [
      'an unlearned skill equipped',
      (v) => v.setUint8(RYUDO + 0x4d, 0xae7 - 0xab4),
      [expect.stringMatching(/^Ryudo: equipped skills not learned, or used twice: \w/)],
    ],
    [
      'one skill on two characters',
      (v) => {
        v.setUint8(0x9d5, 1)
        for (const at of [RYUDO, RYUDO + 0x6c]) v.setUint8(at + 0x4d, 0xae7 - 0xab4)
      },
      [expect.stringMatching(/^Elena: equipped skills not learned, or used twice: \w/)],
    ],
    ['a swapped move', (v) => v.setUint8(0x5fc, 70), [expect.stringMatching(/^Ryudo: not as the game has them: \w/)]],
    [
      'a move before its time', // Sky Dragon Slash opens at 28600
      (v) => {
        v.setUint16(0xebc, 28400)
        v.setUint8(0x609, 1)
      },
      ['Ryudo: learned too early: Sky Dragon Slash'],
    ],
    [
      "a book's last skill first",
      (v) => v.setUint8(0x9d4 + 5 * 4 + 1, 1),
      [expect.stringMatching(/^Adventure Book: learned too early: \w/)],
    ],
  ])('finds %s', (_, edit, want) => {
    expect(edited(edit)).toEqual(want)
  })

  it('gives a maxed save a line per kind, naming the first few', () => {
    const got = edited((v) => new Uint8Array(v.buffer).fill(0xff, RYUDO, 0xab4))
    expect(got.length).toBeLessThan(80)
    expect(got.join('\n')).toMatch(/and \d+ more/)
  })
})
