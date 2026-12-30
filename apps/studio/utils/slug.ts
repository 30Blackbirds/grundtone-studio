// Nordic chars don't decompose under NFD (they're atomic codepoints), so
// transliterate them explicitly before stripping combining marks.
const NORDIC_MAP: Record<string, string> = {
  æ: 'ae',
  ø: 'o',
  å: 'a',
  ä: 'a',
  ö: 'o',
  ü: 'u',
  ñ: 'n',
}

export const SLUG_MAX = 64

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[æøåäöüñ]/g, (c) => NORDIC_MAP[c] ?? c)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, SLUG_MAX)
    .replace(/^-+|-+$/g, '')
}

/** `shop`, or `shop-2` when `shop` is taken. */
export function freeSlug(wanted: string, taken: Iterable<string>): string {
  const used = new Set(taken)
  let slug = wanted
  for (let n = 2; used.has(slug); n += 1) {
    const ending = `-${n}`
    slug = `${wanted.slice(0, SLUG_MAX - ending.length)}${ending}`
  }
  return slug
}
