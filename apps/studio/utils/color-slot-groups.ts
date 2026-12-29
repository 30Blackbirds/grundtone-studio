import type { ColorSlot } from '~~/server/lib/tokens'

/** The colours people change most, in the order the editor shows them first. */
export const MAIN_COLORS: readonly ColorSlot[] = [
  'primary',
  'onPrimary',
  'background',
  'text',
  'textSecondary',
]

/** Every colour, in groups. `key` is the name under tokens.group in the locales. */
export const COLOR_SLOT_GROUPS: ReadonlyArray<{ key: string; slots: readonly ColorSlot[] }> = [
  {
    key: 'brand',
    slots: [
      'primary',
      'primaryLight',
      'primaryDark',
      'onPrimary',
      'secondary',
      'secondaryLight',
      'secondaryDark',
    ],
  },
  {
    key: 'surfaces',
    slots: [
      'background',
      'backgroundAlt',
      'surface',
      'surfaceAlt',
      'surfaceRaised',
      'surfaceOverlay',
      'modalBackdrop',
    ],
  },
  {
    key: 'text',
    slots: [
      'text',
      'textSecondary',
      'textTertiary',
      'textPlaceholder',
      'textDisabled',
      'textInverse',
    ],
  },
  { key: 'borders', slots: ['borderLight', 'borderMedium', 'borderStrong', 'borderInverse'] },
  { key: 'focus', slots: ['focus', 'focusRing'] },
  {
    key: 'status',
    slots: [
      'success',
      'successLight',
      'successDark',
      'warning',
      'warningLight',
      'warningDark',
      'error',
      'errorLight',
      'errorDark',
      'info',
      'infoLight',
      'infoDark',
    ],
  },
  { key: 'neutral', slots: ['neutral', 'desk', 'deskDot', 'titlebarStripe'] },
]
