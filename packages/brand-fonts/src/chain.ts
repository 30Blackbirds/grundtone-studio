// Which fonts a page may fall back to, and the CSS for it. Used by the server
// for the published file and by the browser for the editor and its preview, so
// they cannot differ. No zod here: it would follow into the browser.

// People choose a KEY, never free CSS. The last fallback decides the generic
// name at the end.
export const FALLBACK_STACKS = {
  'system-grotesk': { fonts: ["'Segoe UI'", 'Roboto'], generic: 'sans-serif' },
  'neutral-grotesk': { fonts: ["'Helvetica Neue'", 'Arial'], generic: 'sans-serif' },
  humanist: { fonts: ['Verdana', 'Geneva'], generic: 'sans-serif' },
  'serif-classic': { fonts: ['Georgia', 'Cambria'], generic: 'serif' },
  'serif-typewriter': { fonts: ["'Times New Roman'", 'Times'], generic: 'serif' },
  monospace: { fonts: ["'SF Mono'", 'Consolas'], generic: 'monospace' },
} as const

export type FallbackKey = keyof typeof FALLBACK_STACKS

/** What a font falls back to until someone chooses. */
export const usualFallback = (slot: string): FallbackKey =>
  slot === 'mono' ? 'monospace' : 'system-grotesk'

/**
 * A family name as it may stand in a CSS string. 🔴 A list of what is REMOVED,
 * not of what is allowed: an allowlist would refuse real names in other scripts.
 * A name ending in `\` escapes the closing quote, and a raw line break ends the
 * string, so the rest is read as new CSS. The schema refuses them too, but what
 * writes the CSS has to be right on its own.
 */
export function cssFamilyName(family: string): string {
  return family.replace(/[\p{C}\p{Zl}\p{Zp}\\'"]/gu, '')
}

export function fontChain(family: string, fallbacks: readonly FallbackKey[]): string {
  const stacks = fallbacks.map((key) => FALLBACK_STACKS[key])
  return [
    `'${cssFamilyName(family)}'`,
    ...stacks.flatMap((s) => s.fonts),
    stacks.at(-1)?.generic ?? 'sans-serif',
  ].join(', ')
}
