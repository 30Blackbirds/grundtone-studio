import { describe, expect, it } from 'vitest'
import { contrastRatio, parseColor } from './contrast'
import { fromLch, toLch } from './oklch'
import { PAIRS, generate, nearestPassing, type Seeds } from './palette'

const MODES = ['light', 'dark'] as const
const ratio = (a: string, b: string) => contrastRatio(parseColor(a)!, parseColor(b)!)

/** Pairs below their limit. A colour that cannot be read is a failure too, not a pass. */
function poor(seeds: Seeds) {
  return MODES.flatMap((mode) => {
    const colors: Record<string, string> = generate(seeds, mode)
    return PAIRS.filter((p) => !(ratio(colors[p.fg]!, colors[p.bg]!) >= p.needs)).map(
      (p) => `${JSON.stringify(seeds)} ${mode}: ${p.fg} on ${p.bg}`,
    )
  })
}

// Fixed seed: a failure is the same colour the next time.
function random(seed: number) {
  let state = seed
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

describe('a theme from brand colours', () => {
  it('has enough contrast for 500 random brands', () => {
    const next = random(20261230)
    const color = () =>
      `#${Math.floor(next() * 0x1000000)
        .toString(16)
        .padStart(6, '0')}`
    const brands = Array.from({ length: 500 }, () => ({
      primary: color(),
      secondary: next() > 0.5 ? color() : undefined,
      neutral: next() > 0.5 ? color() : undefined,
    }))
    expect(new Set(brands.map((b) => b.primary)).size).toBeGreaterThan(490)
    expect(brands.flatMap(poor)).toEqual([])
  })

  it('has enough contrast for black, white, grey and very strong colours', () => {
    const extremes = ['#000000', '#ffffff', '#808080', '#ffff00', '#00ff00', '#0000ff', '#ff0000']
    const seeds = extremes.flatMap((primary) =>
      extremes.map((other) => ({ primary, secondary: other, neutral: other })),
    )
    expect(seeds.flatMap(poor)).toEqual([])
  })

  it('shows a button under the pointer, also when the brand is black or white', () => {
    for (const primary of ['#000000', '#ffffff', '#0059b3', '#ffee00'])
      for (const mode of MODES) {
        const c = generate({ primary }, mode)
        expect(ratio(c.primary, c.primaryDark), `${primary} ${mode}`).toBeGreaterThan(1.1)
      }
  })

  it('uses the main colour itself when it can be read', () => {
    expect(generate({ primary: '#0059b3' }, 'light').primary).toBe('#0059b3')
    expect(generate({ primary: '#ABC' }, 'dark').primary).toBe('#aabbcc')
  })

  it('moves a main colour that cannot be read, and keeps its hue', () => {
    const { primary } = generate({ primary: '#ffee00' }, 'light')
    expect(primary).not.toBe('#ffee00')
    expect(toLch(parseColor(primary)!).h).toBeCloseTo(toLch(parseColor('#ffee00')!).h, 1)
  })

  it('takes the grey tone from its own colour, and the second colour changes only its own', () => {
    const plain = generate({ primary: '#0059b3' }, 'light')
    const warm = generate({ primary: '#0059b3', neutral: '#8d6e63' }, 'light')
    expect(warm.surface).not.toBe(plain.surface)
    expect(warm.desk).not.toBe(plain.desk)
    expect(warm.primary).toBe(plain.primary)

    const two = generate({ primary: '#0059b3', secondary: '#c2185b' }, 'light')
    const changed = Object.entries(two).filter(([k, v]) => plain[k as keyof typeof plain] !== v)
    expect(changed.map(([k]) => k).sort()).toEqual(['secondary', 'secondaryDark', 'secondaryLight'])
  })

  it('refuses what is not a hex colour, and names the field', () => {
    expect(() => generate({ primary: '#00' }, 'light')).toThrow(/^primary/)
    expect(() => generate({ primary: '#000', neutral: 'red' }, 'light')).toThrow(/^neutral/)
  })
})

describe('the nearest colour that passes', () => {
  const colors = generate({ primary: '#0059b3' }, 'light')

  it('is suggested for a hand-set colour that cannot be read', () => {
    const fix = nearestPassing({ ...colors, textSecondary: '#c0c0c0' }, 'textSecondary')!
    expect(ratio(fix, colors.background)).toBeGreaterThanOrEqual(4.5)
    // Nearest: the first one that passes, not simply black.
    expect(ratio(fix, colors.surface)).toBeLessThan(4.8)
  })

  it('is the colour itself when it passes', () => {
    expect(nearestPassing({ ...colors, text: '#222222' }, 'text')).toBe('#222222')
  })

  it('is null when no lightness passes, or the colour cannot be calculated', () => {
    // White needs a darker colour, dark grey a lighter one.
    const stuck = { ...colors, background: '#ffffff', surface: '#333333', surfaceRaised: '#ffffff' }
    expect(nearestPassing({ ...stuck, primary: '#777777' }, 'primary')).toBeNull()
    expect(nearestPassing({ ...colors, text: 'rgba(0,0,0,0.5)' }, 'text')).toBeNull()
  })
})

it('a colour survives the way through OKLCH', () => {
  for (const color of ['#0059b3', '#ffcc00', '#808080', '#000000', '#ffffff'])
    expect(fromLch(toLch(parseColor(color)!))).toBe(color)
})
