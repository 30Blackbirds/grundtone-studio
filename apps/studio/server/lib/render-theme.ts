import { renderTokensCss } from './css-renderer'
import { tokensSchema, type Tokens } from './tokens'

/** The two files apps read, made from a stored theme. Publishing and test keys share it. */
export function renderTheme(stored: unknown): { tokens: Tokens; json: string; css: string } {
  const tokens = tokensSchema.parse(stored) as Tokens
  return { tokens, json: JSON.stringify(tokens, null, 2), css: renderTokensCss(tokens) }
}
