import { describe, expect, it } from 'vitest'
import { FIELDS, isDci, load, MIN_SIZE, read, readName, swapWords, write, writeName } from '../src/save'

const blank = () => load(new Uint8Array(0x1000))
const field = (name: string) => {
  const f = FIELDS.find((f) => f.name === name)
  if (!f) throw new Error(`no field ${name}`)
  return f
}

describe('save', () => {
  it('writes gold as little endian u32 (the guide example)', () => {
    const view = blank()
    write(view, field('Gold'), 100000)
    expect([...new Uint8Array(view.buffer, 0x2c0, 4)]).toEqual([0xa0, 0x86, 0x01, 0x00])
    expect(read(view, field('Gold'))).toBe(100000)
  })

  it('round-trips a u8 item and rejects out of range values', () => {
    const view = blank()
    write(view, field('Panacea'), 99)
    expect(view.getUint8(0xb30)).toBe(99)
    expect(() => write(view, field('Panacea'), 100)).toThrow()
    expect(() => write(view, field('Holy Egg'), 2)).toThrow()
    expect(() => write(view, field('Gold'), -1)).toThrow()
    expect(() => write(view, field('Gold'), 1.5)).toThrow()
  })

  it('round-trips the save point name, null padded', () => {
    const view = blank()
    view.setUint8(0x294 + 31, 0x41)
    writeName(view, 'Garlyle Base')
    expect(readName(view)).toBe('Garlyle Base')
    expect(view.getUint8(0x294 + 31)).toBe(0)
    writeName(view, 'x'.repeat(40))
    expect(readName(view)).toBe('x'.repeat(32))
    expect(() => writeName(view, 'héllo')).toThrow()
  })

  it('rejects files too small to be a save', () => {
    expect(() => load(new Uint8Array(MIN_SIZE - 1))).toThrow()
  })

  it('has unique, non-overlapping offsets inside the file', () => {
    const used = new Set<number>()
    for (const f of FIELDS) {
      for (let i = 0; i < (f.type === 'u8' ? 1 : 4); i++) {
        const at = f.offset + i
        expect(used.has(at), `${f.name} overlaps at ${at.toString(16)}`).toBe(false)
        expect(at).toBeLessThan(MIN_SIZE)
        used.add(at)
      }
    }
  })
})

describe('dci', () => {
  it('tells .dci from .VMS by length and un-reverses 4-byte words', () => {
    expect(isDci(new Uint8Array(32 + 512))).toBe(true)
    expect(isDci(new Uint8Array(512))).toBe(false)
    const words = new Uint8Array([4, 3, 2, 1, 8, 7, 6, 5])
    expect([...swapWords(words)]).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(swapWords(swapWords(words))).toEqual(words)
  })
})
