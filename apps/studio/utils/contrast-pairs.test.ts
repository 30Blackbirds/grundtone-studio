import { describe, expect, it } from 'vitest'
import type { Tokens } from '~~/server/lib/tokens'
import { poorPairs, resolvedColors, slotContrast } from './contrast-pairs'

const readable = {
  background: '#ffffff',
  surface: '#ffffff',
  text: '#000000',
  textSecondary: '#333333',
  textTertiary: '#555555',
  primary: '#003366',
  primaryDark: '#002244',
  primaryLight: '#004488',
  onPrimary: '#ffffff',
  secondary: '#dddddd',
}
const theme = (colors: object, dark?: object) =>
  ({ colors: { ...readable, ...colors }, ...(dark ? { dark: { colors: dark } } : {}) }) as Tokens

describe('poorPairs', () => {
  it('is zero for a readable theme', () => {
    expect(poorPairs(theme({})).length).toBe(0)
  })

  it('counts each pair that is hard to read', () => {
    expect(poorPairs(theme({ textSecondary: '#bbbbbb' })).length).toBe(1)
    // Text on background and on surface, both white.
    expect(poorPairs(theme({ text: '#aaaaaa' })).length).toBeGreaterThanOrEqual(2)
  })

  it('holds small text to 4.5 and large text to 3', () => {
    // #888 on white is 3.5 : 1.
    expect(poorPairs(theme({ textSecondary: '#888888' })).length).toBe(1)
    expect(poorPairs(theme({ textTertiary: '#888888' })).length).toBe(0)
  })

  it('adds the warnings of the dark colours', () => {
    expect(poorPairs(theme({}, { textSecondary: '#cccccc' })).length).toBe(1)
  })

  it('does not count a colour it cannot read', () => {
    expect(poorPairs(theme({ textSecondary: 'var(--grey)' })).length).toBe(0)
  })
})

describe('slotContrast', () => {
  const at = (colors: object, slot: 'text' | 'focus' | 'onPrimary') =>
    slotContrast(resolvedColors(theme(colors), 'base'), slot)

  it('takes the pair furthest below what it needs', () => {
    expect(at({ surface: '#777777', secondary: '#eeeeee' }, 'text')).toMatchObject({
      other: 'surface',
      needs: 4.5,
    })
  })

  it('never lets a pair that cannot be calculated pass for a good one', () => {
    expect(at({ surface: 'rgb(255 255 255 / 50%)' }, 'text')).toMatchObject({
      other: 'surface',
      result: null,
      poor: false,
    })
  })

  it('still says what is poor when another pair cannot be calculated', () => {
    expect(at({ surface: 'var(--x)', text: '#aaaaaa' }, 'text')).toMatchObject({
      other: 'secondary',
      poor: true,
    })
  })

  it('has nothing to say about a colour without text', () => {
    expect(at({}, 'focus')).toBeNull()
  })
})
