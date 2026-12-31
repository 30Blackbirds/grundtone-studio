// The pictures Studio makes from one text. This is the only list of them.

interface Inset {
  top: number
  right: number
  bottom: number
  left: number
}

export interface PostSize {
  w: number
  h: number
  group: 'social' | 'banner'
  /** The largest file the service takes. */
  maxBytes: number
  /** Smallest letters that can be read where the picture is shown, in its own pixels. */
  least: { heading: number; line: number }
  /** Parts of each side, 0 to 1, that the service covers or cuts away. */
  covered?: Inset
}

const KB = 1024
// A phone shows a post at about a third of its size.
const social = { group: 'social', maxBytes: 8 * KB * KB, least: { heading: 48, line: 30 } } as const
// Google Ads takes no larger picture: support.google.com/google-ads/answer/1722096
const banner = { group: 'banner', maxBytes: 150 * KB, least: { heading: 14, line: 12 } } as const

export const POST_SIZES = {
  portrait: { ...social, w: 1080, h: 1350 },
  square: { ...social, w: 1080, h: 1080 },
  // Meta asks for these edges to be free, and for more at the bottom in ads:
  // facebook.com/business/ads-guide/update/image/instagram-story
  story: {
    ...social,
    w: 1080,
    h: 1920,
    covered: { top: 0.14, right: 0.06, bottom: 0.35, left: 0.06 },
  },
  link: { ...social, w: 1200, h: 630 },
  // X shows 3:1. LinkedIn asks for 1584 by 396 (linkedin.com/help/linkedin/answer/a568217),
  // so it cuts an eighth from the top and the bottom. Both put the profile picture
  // over the lower left corner.
  cover: {
    ...social,
    w: 1584,
    h: 528,
    covered: { top: 0.125, right: 0, bottom: 0.125, left: 0.3 },
  },
  billboard: { ...banner, w: 970, h: 250 },
  leaderboard: { ...banner, w: 728, h: 90 },
  rectangle: { ...banner, w: 300, h: 250 },
  skyscraper: { ...banner, w: 160, h: 600 },
} as const satisfies Record<string, PostSize>

export type PostSizeId = keyof typeof POST_SIZES
export const POST_SIZE_IDS = Object.keys(POST_SIZES) as PostSizeId[]
export const POST_GROUPS = ['social', 'banner'] as const
