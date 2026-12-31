import type { Usage, UsageSums } from '~~/server/lib/usage'

// How the numbers of the dashboard are written and drawn.

/** The top of a scale: the nearest round number that holds the highest day. */
export function scaleTop(values: number[]): number {
  const max = Math.max(4, ...values)
  const unit = 10 ** Math.floor(Math.log10(max))
  return [1, 1.6, 2, 3, 4, 6, 8, 10].map((m) => m * unit).find((top) => top >= max)!
}

/**
 * Calls for files a day against the same number of days before, in whole percent. Null
 * when there is nothing to compare. Today is left out: it is not over, and would pull it down.
 */
export function changePerDay(days: Usage['days'], before: UsageSums): number | null {
  const over = days.slice(0, -1)
  if (!before.files || !over.length) return null
  const now = addUp(over).files / over.length
  return Math.round((now / (before.files / days.length) - 1) * 100)
}

export function dataSize(bytes: number, locale: string): string {
  const [unit, size] =
    bytes >= 1e9 ? ['gigabyte', 1e9] : bytes >= 1e6 ? ['megabyte', 1e6] : ['kilobyte', 1e3]
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: unit as string,
    maximumFractionDigits: bytes >= 1e9 ? 1 : 0,
  }).format(bytes / (size as number))
}

/** `day` is a date in UTC, so it is written in UTC: elsewhere it would be the day before. */
export const shortDay = (day: string, locale: string): string =>
  new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    new Date(`${day}T00:00:00Z`),
  )

export function addUp(days: Usage['days']): UsageSums {
  const sums = { files: 0, api: 0, refused: 0, bytes: 0 }
  for (const day of days) {
    for (const key of Object.keys(sums) as (keyof UsageSums)[]) sums[key] += day[key]
  }
  return sums
}

/** Dates and plain numbers only, so nothing needs quotes. */
export const usageCsv = (days: Usage['days']): string =>
  ['day,file_calls,api_calls,refused,bytes']
    .concat(days.map((d) => [d.day, d.files, d.api, d.refused, d.bytes].join(',')))
    .join('\r\n')
