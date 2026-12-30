import { defaultColorPreset, defaultColorPresetDark } from '@grundtone/core'
import { PAIRS, generate } from '@grundtone-studio/palette'
import { describe, expect, it } from 'vitest'
import { COLOR_SLOTS } from '../server/lib/tokens'
import { CONTRAST_PAIRS, poorPairs } from '../utils/contrast-pairs'

// The palette package knows nothing of Studio, so what must agree is held here.
const light = generate({ primary: '#0059b3' }, 'light')
const dark = generate({ primary: '#0059b3' }, 'dark')

describe('the palette package and Studio', () => {
  it('have the same 42 colours', () => {
    expect(Object.keys(light).sort()).toEqual([...COLOR_SLOTS].sort())
    expect(Object.keys(dark).sort()).toEqual([...COLOR_SLOTS].sort())
  })

  it('a generated theme never gets a contrast warning', () => {
    const promised = PAIRS.map((p) => `${p.fg} ${p.bg}`)
    for (const p of CONTRAST_PAIRS) expect(promised).toContain(`${p.fg} ${p.bg}`)
    expect(poorPairs({ colors: light, dark: { colors: dark } })).toEqual([])
  })

  it('have the status colours of the design system', () => {
    const status = COLOR_SLOTS.filter((s) => /^(success|warning|error|info)/.test(s))
    expect(status).toHaveLength(12)
    for (const slot of status) {
      expect(light[slot], slot).toBe(defaultColorPreset[slot])
      expect(dark[slot], slot).toBe(defaultColorPresetDark[slot])
    }
  })
})
