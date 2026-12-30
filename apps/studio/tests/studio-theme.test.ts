import { readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { contrastRatio, parseColor } from '@grundtone-studio/palette'

// Studio's own colours on top of the design system's, as the browser gets them.
// It reads the files, so it cannot see a rule that uses the wrong pair of tokens.
// The design system is a dependency of @grundtone/nuxt, so it is found from there.
const nuxtModule = realpathSync(resolve(__dirname, '../node_modules/@grundtone/nuxt'))
const designSystem = createRequire(`${nuxtModule}/`).resolve('@grundtone/design-system/css')
const css = [designSystem, resolve(__dirname, '../assets/css/theme.css')].map((file) =>
  readFileSync(file, 'utf8'),
)

const HEX_PAIR = /--color-([a-z-]+):\s*light-dark\((#[0-9a-f]{3,6}), (#[0-9a-f]{3,6})\)/g
const light: Record<string, string> = {}
const dark: Record<string, string> = {}
for (const [, name, l, d] of css.join('\n').matchAll(HEX_PAIR)) {
  light[name!] = l!
  dark[name!] = d!
}

const PAGE = ['background', 'surface', 'surface-alt', 'surface-raised']
const TEXT = ['text', 'text-secondary', 'text-tertiary', 'text-placeholder', 'primary', 'info-dark']
const pairs: [string, string, number][] = [
  ...TEXT.flatMap((fg) => PAGE.map((bg): [string, string, number] => [fg, bg, 4.5])),
  ['on-primary', 'primary', 4.5],
  ['on-primary', 'primary-dark', 4.5],
  ['text', 'secondary', 4.5],
  ['text', 'secondary-dark', 4.5],
  ['text-inverse', 'text', 4.5],
  ['info-dark', 'info-light', 4.5],
  ['error', 'surface', 4.5],
  ['error', 'background', 4.5],
  // Fields, button edges and the focus mark.
  ...['border-medium', 'border-strong', 'focus', 'focus-ring'].flatMap((fg) =>
    PAGE.map((bg): [string, string, number] => [fg, bg, 3]),
  ),
]

describe.each([
  ['light', light],
  ['dark', dark],
])('the Studio theme, %s', (_mode, colors) => {
  it.each(pairs)('%s on %s has at least %s:1', (fg, bg, min) => {
    expect(contrastRatio(parseColor(colors[fg])!, parseColor(colors[bg])!)).toBeGreaterThanOrEqual(
      min,
    )
  })
})

it('is the ink theme, not the design system defaults', () => {
  expect([light.primary, dark.primary]).toEqual(['#1b1a2e', '#f1eff6'])
})

it('outranks the :root that @grundtone/nuxt loads after it', () => {
  expect(css[1]!.match(/^:root\S* \{/gm)).toEqual([':root:root {'])
})
