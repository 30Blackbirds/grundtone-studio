# @grundtone-studio/palette

Makes every colour of a Studio theme, light and dark, from a main colour and optionally a second
colour and a grey tone. Pure functions without dependencies, so the browser and the server get the
same answer.

```ts
import { generate, nearestPassing } from '@grundtone-studio/palette'

const light = generate({ primary: '#0059b3' }, 'light')
light.primary // the main colour, or the nearest one that can be read
```

- `generate(seeds, mode)`: all 42 colours. Every pair in `PAIRS` has enough contrast: 4.5:1 for text
  and 3:1 for lines and focus (WCAG 2.1).
- `nearestPassing(colors, slot)`: the colour nearest to a hand-set one that passes, or `null`.
- `contrast.ts` and `oklch.ts`: the maths, also used by the editor and the tone bars.

If the main colour cannot be read on the page, `generate` uses a lighter or darker one. Compare
`primary` with the colour you gave to tell people about it.

The status colours are fixed and equal to the ones in `@grundtone/core`. They are written here and
not imported, so an update of the design system cannot change a brand's theme by itself.
