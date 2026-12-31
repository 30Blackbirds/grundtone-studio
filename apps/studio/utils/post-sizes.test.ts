import { expect, it } from 'vitest'
import { POST_SIZES } from './post-sizes'

// Written out here once more, from the services' own pages, so that a change to the
// list is a choice and not a slip.
it('makes the nine sizes the services ask for', () => {
  const sizes = Object.entries(POST_SIZES).map(([id, s]) => `${id} ${s.w}x${s.h}`)
  expect(sizes).toEqual([
    'portrait 1080x1350',
    'square 1080x1080',
    'story 1080x1920',
    'link 1200x630',
    'cover 1584x528',
    'billboard 970x250',
    'leaderboard 728x90',
    'rectangle 300x250',
    'skyscraper 160x600',
  ])
})

it('keeps the text of a cover in the part that LinkedIn shows', () => {
  const { h, covered } = POST_SIZES.cover
  expect(h * (1 - covered.top - covered.bottom)).toBe(396)
})

it('keeps to the largest file each service takes', () => {
  for (const s of Object.values(POST_SIZES)) {
    expect(s.maxBytes).toBe(s.group === 'banner' ? 150 * 1024 : 8 * 1024 * 1024)
  }
})
