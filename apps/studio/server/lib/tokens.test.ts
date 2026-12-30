import { describe, it, expect } from 'vitest'
import { tokensSchema, DEFAULT_TOKENS, resolveMode, type FontSlot } from './tokens'

describe('tokensSchema', () => {
  it('accepts DEFAULT_TOKENS', () => {
    expect(tokensSchema.safeParse(DEFAULT_TOKENS).success).toBe(true)
  })

  it('accepts a partial colors object', () => {
    const res = tokensSchema.safeParse({ colors: { primary: '#000' } })
    expect(res.success).toBe(true)
  })

  it('rejects an invalid color', () => {
    const res = tokensSchema.safeParse({ colors: { primary: 'not a color!' } })
    expect(res.success).toBe(false)
  })

  it('accepts valid CSS length units in radius', () => {
    for (const v of ['0.5rem', '8px', '50%', '0']) {
      const res = tokensSchema.safeParse({ radius: { md: v } })
      expect(res.success).toBe(true)
    }
  })

  it('rejects unknown top-level keys (strict mode)', () => {
    const res = tokensSchema.safeParse({ shadows: { md: '0 2px 4px #000' } })
    expect(res.success).toBe(false)
  })

  it('accepts CSS variables in color values', () => {
    const res = tokensSchema.safeParse({ colors: { primary: 'var(--color-brand)' } })
    expect(res.success).toBe(true)
  })
})

describe('dark overrides (override model, 2026-07-29)', () => {
  it('accepts a dark layer with partial color overrides', () => {
    const res = tokensSchema.safeParse({
      colors: { primary: '#0059b3', background: '#ffffff' },
      dark: { colors: { background: '#111318', text: '#e8eaef' } },
    })
    expect(res.success).toBe(true)
  })

  it('rejects non-color groups in the dark layer (v1 scope)', () => {
    const res = tokensSchema.safeParse({ dark: { spacing: { md: '1rem' } } })
    expect(res.success).toBe(false)
  })

  it('rejects invalid colors inside the dark layer', () => {
    const res = tokensSchema.safeParse({ dark: { colors: { primary: 'not a color;' } } })
    expect(res.success).toBe(false)
  })

  it('resolveMode(dark) merges dark colors over base and drops the dark key', () => {
    const resolved = resolveMode(
      {
        colors: { primary: '#0059b3', background: '#ffffff' },
        spacing: { md: '1rem' },
        dark: { colors: { background: '#111318' } },
      },
      'dark',
    )
    expect(resolved.colors).toEqual({ primary: '#0059b3', background: '#111318' })
    expect(resolved.spacing).toEqual({ md: '1rem' })
    expect('dark' in resolved).toBe(false)
  })

  it('resolveMode(light) and empty dark layers return the base unchanged', () => {
    const base = { colors: { primary: '#0059b3' } }
    expect(
      resolveMode({ ...base, dark: { colors: { primary: '#3b82f6' } } }, 'light').colors,
    ).toEqual({ primary: '#0059b3' })
    expect(resolveMode({ ...base, dark: {} }, 'dark').colors).toEqual({ primary: '#0059b3' })
  })
})

describe('brand-assets (two-slot revision 2026-08-04)', () => {
  const curatedSlot = {
    source: 'curated',
    family: 'Manrope',
    weights: [400, 700],
    fallbacks: ['neutral-grotesk', 'system-grotesk'],
  }
  const customSlot = {
    source: 'custom',
    family: 'Asp Grotesk',
    weights: [400, 700],
    files: {
      '400': 'fonts/body-asp-grotesk-400.woff2',
      '700': 'fonts/body-asp-grotesk-700.woff2',
    },
    fallbacks: ['serif-classic'],
  }

  it('accepts a logo reference with matching type', () => {
    expect(
      tokensSchema.safeParse({ assets: { logo: { file: 'logo.svg', type: 'svg' } } }).success,
    ).toBe(true)
  })

  it('rejects traversal/absolute logo references', () => {
    for (const file of ['../secret.svg', '/etc/passwd', 'https://evil.example/logo.svg', 'x.svg']) {
      expect(tokensSchema.safeParse({ assets: { logo: { file, type: 'svg' } } }).success).toBe(
        false,
      )
    }
  })

  it('accepts heading+body slots (curated + custom) with fallback keys', () => {
    const res = tokensSchema.safeParse({
      typography: { slots: { heading: curatedSlot, body: customSlot } },
    })
    expect(res.success).toBe(true)
  })

  it('rejects free-text fallbacks and >2 fallbacks', () => {
    expect(
      tokensSchema.safeParse({
        typography: { slots: { heading: { ...curatedSlot, fallbacks: ['Comic Sans MS'] } } },
      }).success,
    ).toBe(false)
    expect(
      tokensSchema.safeParse({
        typography: {
          slots: {
            heading: {
              ...curatedSlot,
              fallbacks: ['neutral-grotesk', 'system-grotesk', 'humanist'],
            },
          },
        },
      }).success,
    ).toBe(false)
  })

  it('enforces the per-family curated weight catalog (IBM Plex Sans has no 800)', () => {
    expect(
      tokensSchema.safeParse({
        typography: {
          slots: {
            heading: {
              source: 'curated',
              family: 'IBM Plex Sans',
              weights: [800],
              fallbacks: ['humanist'],
            },
          },
        },
      }).success,
    ).toBe(false)
    expect(
      tokensSchema.safeParse({
        typography: {
          slots: {
            heading: {
              source: 'curated',
              family: 'Manrope',
              weights: [800],
              fallbacks: ['humanist'],
            },
          },
        },
      }).success,
    ).toBe(true)
  })

  it('takes 12 font files over the three slots, and not one more', () => {
    const files = (heading: number[]) =>
      tokensSchema.safeParse({
        typography: {
          slots: {
            heading: { ...curatedSlot, family: 'Inter', weights: heading },
            body: { ...curatedSlot, family: 'Inter', weights: [400, 500, 600, 700, 800] },
            mono: {
              source: 'custom',
              family: 'Asp Mono',
              weights: [400, 700],
              files: { 400: 'fonts/mono-asp-400.woff2', 700: 'fonts/mono-asp-700.woff2' },
              fallbacks: ['monospace'],
            },
          },
        },
      })
    expect(files([400, 500, 600, 700, 800]).success).toBe(true)
    // Five weights is all a slot can have, so the 13th file is one more for code.
    const thirteen = files([400, 500, 600, 700, 800]).data!
    const mono = thirteen.typography!.slots!.mono as Extract<FontSlot, { source: 'custom' }>
    mono.weights.push(800)
    mono.files[800] = 'fonts/mono-asp-800.woff2'
    const over = tokensSchema.safeParse(thirteen)
    expect(over.error?.issues.map((i) => i.message)).toEqual(['at most 12 font files in total'])
  })

  it('rejects custom slots where files and weights diverge', () => {
    expect(
      tokensSchema.safeParse({
        typography: {
          slots: {
            body: { ...customSlot, files: { '400': 'fonts/body-asp-grotesk-400.woff2' } },
          },
        },
      }).success,
    ).toBe(false)
  })

  it('rejects font files with traversal or wrong format', () => {
    for (const file of ['../x.woff2', 'fonts/../x.woff2', 'fonts/x.ttf', 'https://e.x/f.woff2']) {
      expect(
        tokensSchema.safeParse({
          typography: {
            slots: {
              body: {
                source: 'custom',
                family: 'X',
                weights: [400],
                files: { '400': file },
                fallbacks: ['humanist'],
              },
            },
          },
        }).success,
      ).toBe(false)
    }
  })
})
