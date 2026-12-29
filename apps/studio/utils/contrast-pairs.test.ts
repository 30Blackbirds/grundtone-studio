import { describe, expect, it } from 'vitest'
import type { Tokens } from '~~/server/lib/tokens'
import { contrastWarnings } from './contrast-pairs'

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

describe('contrastWarnings', () => {
  it('is zero for a readable theme', () => {
    expect(contrastWarnings(theme({}))).toBe(0)
  })

  it('counts each pair that is hard to read', () => {
    expect(contrastWarnings(theme({ textSecondary: '#bbbbbb' }))).toBe(1)
    // Text on background and on surface, both white.
    expect(contrastWarnings(theme({ text: '#aaaaaa' }))).toBeGreaterThanOrEqual(2)
  })

  it('holds small text to 4.5 and large text to 3', () => {
    // #888 on white is 3.5 : 1.
    expect(contrastWarnings(theme({ textSecondary: '#888888' }))).toBe(1)
    expect(contrastWarnings(theme({ textTertiary: '#888888' }))).toBe(0)
  })

  it('adds the warnings of the dark colours', () => {
    expect(contrastWarnings(theme({}, { textSecondary: '#cccccc' }))).toBe(1)
  })

  it('does not count a colour it cannot read', () => {
    expect(contrastWarnings(theme({ textSecondary: 'var(--grey)' }))).toBe(0)
  })
})
