import { describe, expect, it } from 'vitest'
import { layoutPost, POST_TEMPLATES, POST_TEXT_MAX, wrap, type LayoutInput } from './post-layout'
import { POST_SIZE_IDS, POST_SIZES, type PostSizeId } from './post-sizes'

// Letters are half as wide as they are tall. Real fonts are looked at in a browser.
const measure = (text: string, size: number) => text.length * size * 0.5
const text = { heading: 'Friday at the Main Stage', line: 'Doors open at 7', button: 'Buy ticket' }
const lay = (id: PostSizeId, more: Partial<LayoutInput> = {}) =>
  layoutPost({ size: POST_SIZES[id], template: 'plain', text, logoRatio: 3, measure, ...more })

const every = POST_SIZE_IDS.flatMap((id) => POST_TEMPLATES.map((t) => [id, t] as const))

/** All that must be read, as boxes. */
function boxes(at: ReturnType<typeof lay>) {
  const block = (b: typeof at.heading, font: 'heading' | 'line') => ({
    x: b.x,
    y: b.y,
    w: Math.max(0, ...b.lines.map((l) => measure(l, b.size))),
    h: b.lines.length * b.lineHeight,
    name: font,
  })
  const areas = { logo: at.logo, button: at.button }
  return [
    block(at.heading, 'heading'),
    block(at.line, 'line'),
    ...Object.entries(areas).flatMap(([name, a]) => (a ? [{ ...a, name }] : [])),
  ]
}

describe('a common text', () => {
  it.each(every)('fits in %s with %s, and nothing lies on anything else', (id, template) => {
    const at = lay(id, { template })
    const { w, h, covered } = POST_SIZES[id] as (typeof POST_SIZES)['story']
    expect(at.fits).toBe(true)
    const all = boxes(at)
    const near = 0.01
    for (const b of all) {
      expect(b.x, b.name).toBeGreaterThanOrEqual((covered?.left ?? 0) * w - near)
      expect(b.y, b.name).toBeGreaterThanOrEqual((covered?.top ?? 0) * h - near)
      expect(b.x + b.w, b.name).toBeLessThanOrEqual(w * (1 - (covered?.right ?? 0)) + near)
      expect(b.y + b.h, b.name).toBeLessThanOrEqual(h * (1 - (covered?.bottom ?? 0)) + near)
    }
    const areas = at.art ? [...all, { ...at.art, name: 'art' }] : all
    areas.forEach((a, i) => {
      for (const b of areas.slice(i + 1)) {
        const apart =
          a.x + a.w <= b.x + near ||
          b.x + b.w <= a.x + near ||
          a.y + a.h <= b.y + near ||
          b.y + b.h <= a.y + near
        expect(apart, `${a.name} and ${b.name}`).toBe(true)
      }
    })
  })

  it('has art in all templates but the plain one', () => {
    expect(lay('square').art).toBeNull()
    expect(lay('square', { template: 'tones' }).art).not.toBeNull()
    expect(lay('square', { template: 'tones' }).artStands).toBe(false)
    expect(lay('story', { template: 'tones' }).artStands).toBe(true)
  })
})

it('keeps the button clear of a picture under it', () => {
  const { art, button } = lay('story', { template: 'picture' })
  expect(art!.y - button!.y - button!.h).toBeGreaterThan(40)
})

describe('a long text', () => {
  const long = (n: number) => ({ ...text, heading: 'words '.repeat(n / 6).trim() })

  it('gets smaller letters until it fits', () => {
    const short = lay('square').heading.size
    const at = lay('square', { text: long(120) })
    expect(at.fits).toBe(true)
    expect(at.heading.size).toBeLessThan(short)
  })

  it.each(every)('is never smaller than can be read in %s with %s', (id, template) => {
    const at = lay(id, { template, text: long(390) })
    expect(at.heading.size).toBeGreaterThanOrEqual(POST_SIZES[id].least.heading)
    expect(at.line.size).toBeGreaterThanOrEqual(POST_SIZES[id].least.line)
  })

  it('does not fit the narrow sizes at 180 letters, and still fits the large ones', () => {
    expect(lay('leaderboard', { text: long(180) }).fits).toBe(false)
    expect(lay('portrait', { text: long(180) }).fits).toBe(true)
  })

  it('does not fit when a word, or the button, is wider than the picture', () => {
    expect(
      lay('skyscraper', { text: { ...text, heading: 'Speedwagonfestivalpladsen' } }).fits,
    ).toBe(false)
    expect(lay('skyscraper', { text: { ...text, button: 'Buy a ticket for the show' } }).fits).toBe(
      false,
    )
    expect(lay('leaderboard', { text: { ...text, button: 'Buy '.repeat(40) } }).fits).toBe(false)
  })

  it('fits nowhere over the limit, and is then not measured to the end', () => {
    let longest = 0
    const at = lay('portrait', {
      text: { ...text, heading: 'a '.repeat(POST_TEXT_MAX) },
      measure: (s, size) => {
        longest = Math.max(longest, s.length)
        return s.length * size * 0.01
      },
    })
    expect(at.fits).toBe(false)
    expect(longest).toBeLessThanOrEqual(POST_TEXT_MAX)
  })
})

describe('what is left out', () => {
  it('has no button without a text for it, and none on a cover', () => {
    expect(lay('square', { text: { ...text, button: '  ' } }).button).toBeNull()
    expect(lay('cover').button).toBeNull()
    expect(lay('story').button).not.toBeNull()
  })

  it('works with no logo, and with no text at all', () => {
    for (const id of POST_SIZE_IDS) {
      const at = lay(id, { logoRatio: null, text: { heading: '', line: '', button: '' } })
      expect(at).toMatchObject({ logo: null, button: null, fits: true })
      expect(at.heading.lines).toEqual([])
    }
  })

  it('moves the logo to its own row when there is no room beside the button', () => {
    const beside = lay('square', { template: 'tones' })
    expect(beside.logo!.x).toBeGreaterThan(beside.button!.x)
    const alone = lay('skyscraper', { template: 'tones' })
    expect(alone.logo!.x).toBe(alone.button!.x)
  })

  it('keeps the shape of the logo', () => {
    for (const id of POST_SIZE_IDS) {
      const { w, h } = lay(id, { logoRatio: 9 }).logo!
      expect(w / h).toBeCloseTo(9)
    }
  })
})

it('breaks lines at words, and where the person did', () => {
  const by = (width: number) => (s: string) => wrap(s, width, (t) => t.length)
  expect(by(11)('Friday at the Stage')).toEqual(['Friday at', 'the Stage'])
  expect(by(40)('Friday\nat the  Stage')).toEqual(['Friday', 'at the Stage'])
  expect(by(4)('Friday at')).toEqual(['Friday', 'at'])
})
