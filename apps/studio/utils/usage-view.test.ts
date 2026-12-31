import { describe, expect, it } from 'vitest'
import { addUp, changePerDay, dataSize, scaleTop, shortDay, usageCsv } from './usage-view'

const day = (d: string, files: number) => ({ day: d, files, api: 1, refused: 2, bytes: 3 })

describe('the numbers of the dashboard', () => {
  it.each([
    [[], 4],
    [[0, 0], 4],
    [[5], 6],
    [[100], 100],
    [[101], 160],
    [[9001, 3], 10_000],
  ])('a scale for %j goes to %i', (values, top) => {
    expect(scaleTop(values)).toBe(top)
  })

  it('🔴 compares whole days, so a day that has just begun is no fall', () => {
    const before = (files: number) => ({ files, api: 0, refused: 0, bytes: 0 })
    const steady = [day('2026-12-29', 100), day('2026-12-30', 100), day('2026-12-31', 0)]
    expect(changePerDay(steady, before(300))).toBe(0)
    expect(changePerDay(steady, before(200))).toBe(50)
    expect(changePerDay(steady, before(600))).toBe(-50)
    expect(changePerDay(steady, before(0))).toBeNull()
  })

  it('writes sizes in the language', () => {
    expect(dataSize(2_340_000_000, 'da')).toBe('2,3 GB')
    expect(dataSize(12_400_000, 'en')).toBe('12 MB')
    expect(dataSize(900, 'en')).toBe('1 kB')
  })

  it('🔴 writes the day it is, also west of Greenwich', () => {
    const zone = process.env.TZ
    process.env.TZ = 'America/New_York'
    expect(shortDay('2026-12-31', 'en')).toBe('Dec 31')
    process.env.TZ = zone
  })

  it('adds up, and gives every day in the file', () => {
    const days = [day('2026-12-30', 10), day('2026-12-31', 0)]
    expect(addUp(days)).toEqual({ files: 10, api: 2, refused: 4, bytes: 6 })
    expect(usageCsv(days).split('\r\n')).toEqual([
      'day,file_calls,api_calls,refused,bytes',
      '2026-12-30,10,1,2,3',
      '2026-12-31,0,1,2,3',
    ])
  })
})
