import {
  FONT_SLOTS,
  SLOT_FAMILY,
  cssFamilyName,
  fontChain,
  fontFileName,
  type FallbackKey,
  type FontSlotKey,
} from '@grundtone-studio/brand-fonts'

interface FontSlot {
  source: string
  family: string
  weights: number[]
  fallbacks: FallbackKey[]
  /** An uploaded font: the file of each weight. */
  files?: Record<string, string>
}
export type FontSlots = Partial<Record<FontSlotKey, FontSlot>>

const chosen = (slots: FontSlots = {}) =>
  FONT_SLOTS.flatMap((key) => {
    const slot = slots[key]
    return slot ? [{ key, slot }] : []
  })

/** The font tokens of the chosen fonts, such as `base` for the text. */
export function slotFamilies(slots?: FontSlots): Record<string, string> {
  return Object.fromEntries(
    chosen(slots).map(({ key, slot }) => [
      SLOT_FAMILY[key],
      fontChain(slot.family, slot.fallbacks),
    ]),
  )
}

/**
 * Makes the fonts known to the page. The browser fetches one when text needs it,
 * and shows the next font in the list until then, and if it never comes.
 * Returns what removes them again.
 */
export function addFonts(
  slots: FontSlots | undefined,
  files: string,
  onError?: (err: unknown) => void,
): () => void {
  // Not in every place tests run, such as jsdom.
  if (!document.fonts) return () => {}
  const faces = chosen(slots).flatMap(({ key, slot }) =>
    slot.weights.map((weight) => {
      const file = slot.files?.[weight] ?? fontFileName(slot.family, weight, key)
      const face = new FontFace(cssFamilyName(slot.family), `url("${files}${file}")`, {
        weight: String(weight),
        display: 'swap',
      })
      face.loaded.catch((cause) =>
        onError?.(
          new Error(`Grundtone: the font ${slot.family} ${weight} was not loaded`, { cause }),
        ),
      )
      document.fonts.add(face)
      return face
    }),
  )
  return () => faces.forEach((face) => document.fonts.delete(face))
}
