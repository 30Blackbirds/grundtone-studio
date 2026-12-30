import { describe, expect, it } from 'vitest'
import { parseColor, relativeLuminance } from '@grundtone-studio/palette'
import { fieldStyle, tones } from './tones'

const luminance = (hex: string) => relativeLuminance(parseColor(hex)!)

describe('tones', () => {
  it.each(['#b3261e', '#e0a100', '#00695c', '#1d5fa8', '#5b3fd0'])(
    '%s gives nine bars from light to dark, with the colour itself as the longest',
    (color) => {
      const bars = tones(color)
      expect(bars).toHaveLength(9)
      expect(bars.filter((b) => b.height === 100)).toEqual([{ color, height: 100 }])
      const light = bars.map((b) => luminance(b.color))
      expect(light).toEqual([...light].sort((a, b) => b - a))
    },
  )

  it.each(['#ffffff', '#000000', '#00ff00', '#ff0'])('%s gives nine valid colours', (color) => {
    const bars = tones(color)
    expect(bars).toHaveLength(9)
    expect(bars.every((b) => parseColor(b.color))).toBe(true)
  })

  it('keeps grey free of colour', () => {
    for (const { color } of tones('#808080')) {
      const { r, g, b } = parseColor(color)!
      expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThanOrEqual(1)
    }
  })

  it.each([null, undefined, '', 'red', 'rgb(1, 2, 3)', 'url(x)'])('%s gives no bars', (color) => {
    expect(tones(color)).toEqual([])
  })
})

describe('fieldStyle', () => {
  it('sets the colour and a text colour that reads on it', () => {
    expect(fieldStyle('#e0a100')).toEqual({ '--field': '#e0a100', '--field-ink': '#050409' })
  })

  it('leaves the plain field when there is no colour to read', () => {
    expect(fieldStyle(null)).toEqual({})
    expect(fieldStyle('var(--x)')).toEqual({})
  })
})
