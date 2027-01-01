/** The three kinds of text a brand has a font for. */
export const FONT_SLOTS = ['heading', 'body', 'mono'] as const
export type FontSlotKey = (typeof FONT_SLOTS)[number]

/** The font token each of them sets, as in `--font-family-base`. */
export const SLOT_FAMILY = { heading: 'heading', body: 'base', mono: 'mono' } as const

/**
 * The slot is in the name, so the same font in two slots is two files. Only ASCII
 * here: the hosted client has this code in it, and a page need not be UTF-8.
 */
export function fontFileName(family: string, weight: number, slot?: FontSlotKey): string {
  const slug =
    family
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'font'
  return slot ? `fonts/${slot}-${slug}-${weight}.woff2` : `fonts/${slug}-${weight}.woff2`
}
