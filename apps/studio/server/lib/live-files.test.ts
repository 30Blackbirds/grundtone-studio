import { beforeEach, describe, expect, it, vi } from 'vitest'
import { hashedName } from './asset-upload'
import { renderTokensCss } from './css-renderer'
import type { Tokens } from './tokens'

// Storage is a map here, so these cells see WHICH bytes end up where. They do
// not see a real S3 answer, and not the licence rows: publish.test.ts and
// activate.test.ts have those.

const objects = new Map<string, string>()
const order: string[] = []
let listFails = false
vi.mock('./storage', async (original) => ({
  paths: (await original<typeof import('./storage')>()).paths,
  objectExists: (key: string) => Promise.resolve(objects.has(key)),
  listObjects: (prefix: string) =>
    listFails
      ? Promise.reject(new Error('AccessDenied'))
      : Promise.resolve([...objects.keys()].filter((key) => key.startsWith(prefix))),
  deleteObject: async (key: string) => {
    order.push(`delete ${key}`)
    objects.delete(key)
  },
  putObject: async (key: string, body: string) => {
    order.push(`put ${key}`)
    objects.set(key, body)
  },
  copyObject: async (from: string, to: string) => {
    // One tick, so a missing `await` shows in `order`.
    await new Promise((r) => setTimeout(r, 1))
    if (!objects.has(from)) throw new Error(`NoSuchKey ${from}`)
    order.push(`copy ${to}`)
    objects.set(to, objects.get(from)!)
  },
}))
let drafts: object[] = []
const clock: string[] = []
const db = {
  select: () => ({ from: () => ({ where: () => Promise.resolve(drafts) }) }),
  update: () => ({
    set: (v: { servingEndedAt: Date | null }) => {
      clock.push(v.servingEndedAt ? 'starts' : 'stops')
      return { where: () => Promise.resolve() }
    },
  }),
  insert: () => ({
    values: () => ({
      onConflictDoUpdate: async () => {
        order.push('pointer')
      },
    }),
  }),
}
vi.mock('../db', () => ({ db }))
vi.mock('./brand-lock', () => ({
  withBrandLock: async (_id: string, work: (tx: unknown) => Promise<unknown>) => {
    order.push('lock')
    try {
      return await work(db)
    } finally {
      order.push('unlock')
    }
  },
}))
vi.mock('./served', () => ({ clearBrand: () => order.push('clear') }))
vi.mock('../db/schema', () => ({
  activeVersion: {},
  configVersion: {},
  fontLicenceAttestation: {},
}))
vi.mock('drizzle-orm', () => ({
  and: () => null,
  eq: () => null,
  inArray: () => null,
  isNull: () => null,
  notInArray: () => null,
}))

const { goLive, missingFiles, missingUploads, restoreOldNames, versionFiles } =
  await import('./live-files')

const P = 'p/brand/'
const LOGO_A = hashedName('logo.svg', '<svg>A</svg>')
const LOGO_B = hashedName('logo.png', 'PNG B')
const FONT_A = hashedName('fonts/heading-rock-700.woff2', 'font A')

const withLogo = (file: string, type: 'svg' | 'png'): Tokens => ({
  assets: { logo: { file, type } },
})
const themeA: Tokens = {
  ...withLogo(LOGO_A, 'svg'),
  typography: {
    slots: {
      heading: {
        source: 'custom',
        family: 'Rock',
        weights: [700],
        files: { '700': FONT_A },
        fallbacks: ['humanist'],
      },
    },
  },
}
const themeB = withLogo(LOGO_B, 'png')

const live = (version: number, tokens: Tokens) =>
  goLive(
    'brand',
    {
      id: `v${version}`,
      number: version,
      tokens,
      json: JSON.stringify(tokens),
      css: renderTokensCss(tokens),
    },
    { userId: 'u', email: null },
  )
/** The four addresses that never change, for a brand with a logo only. */
const fixed = (type: string) =>
  ['logo', 'logo-dark', 'favicon', 'app-icon'].map((name) => `${P}current/${name}.${type}`)
const served = () => [...objects.keys()].filter((k) => k.startsWith(`${P}current/`)).sort()

beforeEach(() => {
  listFails = false
  drafts = []
  clock.length = 0
  order.length = 0
  objects.clear()
  objects.set(`${P}v1/${LOGO_A}`, '<svg>A</svg>')
  objects.set(`${P}v1/${FONT_A}`, 'font A')
  objects.set(`${P}v2/${LOGO_B}`, 'PNG B')
})

describe('making a version live', () => {
  it('goes back to the whole version: logo A and the font are served again', async () => {
    await live(1, themeA)
    await live(2, themeB)
    expect(served()).toEqual([`${P}current/${LOGO_B}`, ...fixed('png')].sort())

    await live(1, themeA)
    expect(objects.get(`${P}current/logo.svg`)).toBe('<svg>A</svg>')
    expect(objects.get(`${P}current/${FONT_A}`)).toBe('font A')
    expect(objects.get(`${P}current.css`)).toContain(FONT_A)
    expect(served()).toEqual(
      [`${P}current/${FONT_A}`, `${P}current/${LOGO_A}`, ...fixed('svg')].sort(),
    )
  })

  it('works for a version from before names had a hash', async () => {
    objects.set(`${P}v0/logo.svg`, 'old')
    await live(1, themeA)
    await live(0, withLogo('logo.svg', 'svg'))
    expect(served()).toEqual(fixed('svg').sort())
    expect(objects.get(`${P}current/logo.svg`)).toBe('old')
  })

  it('brings the icons and the dark logo of the version, and takes them away again', async () => {
    const dark = hashedName('logo-dark.svg', 'dark')
    const icon = hashedName('favicon.png', 'icon')
    objects.set(`${P}v4/${LOGO_A}`, 'A')
    objects.set(`${P}v4/${dark}`, 'dark')
    objects.set(`${P}v4/${icon}`, 'icon')
    await live(4, {
      assets: {
        logo: { file: LOGO_A, type: 'svg' },
        logoDark: { file: dark, type: 'svg' },
        favicon: { file: icon, type: 'png' },
      },
    })
    const now = (name: string) => objects.get(`${P}current/${name}`)
    expect(['logo.svg', 'logo-dark.svg', 'favicon.png', 'app-icon.png'].map(now)).toEqual([
      'A',
      'dark',
      'icon',
      'icon',
    ])

    await live(2, themeB)
    expect(now('favicon.png')).toBe('PNG B')
    expect(now('logo-dark.svg')).toBeUndefined()
    expect(now(icon)).toBeUndefined()
  })

  it('stops serving the logo when the version has none', async () => {
    await live(1, themeA)
    await live(3, {})
    expect(served()).toEqual([])
  })

  it('writes files, stylesheet and pointer in that order, all inside the lock, then clears', async () => {
    await live(2, themeB)
    order.length = 0
    await live(1, themeA)
    const kinds = order.map((o) => o.split(' ')[0])
    expect(kinds).toEqual([
      'lock',
      // A logo, a font and the four addresses; then the old logo and its four.
      ...Array(6).fill('copy'),
      ...['put', 'put'],
      ...Array(5).fill('delete'),
      ...['pointer', 'unlock', 'clear'],
    ])
  })

  it('leaves the live theme alone when a file cannot be copied', async () => {
    await live(2, themeB)
    objects.delete(`${P}v1/${FONT_A}`)
    await expect(live(1, themeA)).rejects.toThrow('NoSuchKey')
    expect(objects.get(`${P}current.json`)).toBe(JSON.stringify(themeB))
    expect(objects.get(`${P}current/logo.png`)).toBe('PNG B')
    expect(order.at(-1)).toBe('clear')
  })

  it('is still live when the storage will not list or delete', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    listFails = true
    await expect(live(1, themeA)).resolves.toBeUndefined()
    expect(objects.get(`${P}current/logo.svg`)).toBe('<svg>A</svg>')
    expect(warn).toHaveBeenCalledOnce()
    // Files that could not be removed are still served.
    expect(clock).toEqual(['stops'])
    warn.mockRestore()
  })
})

describe('the files of a version', () => {
  it('names what is gone from the archive', async () => {
    expect(await missingFiles('brand', 1, themeA)).toEqual([])
    objects.delete(`${P}v1/${FONT_A}`)
    expect(await missingFiles('brand', 1, themeA)).toEqual([FONT_A])
  })

  it('names the uploads a draft uses that this brand does not have', async () => {
    objects.set(`${P}draft/${LOGO_A}`, '<svg>A</svg>')
    expect(await missingUploads('brand', themeA)).toEqual([FONT_A])
  })

  it('includes the fonts Studio has itself', () => {
    const tokens: Tokens = {
      typography: {
        slots: {
          body: { source: 'curated', family: 'Inter', weights: [400], fallbacks: ['humanist'] },
        },
      },
    }
    expect(versionFiles(tokens).map((f) => f.name)).toEqual(['fonts/body-inter-400.woff2'])
  })
})

describe('going back to a version from before names had a hash', () => {
  const old = withLogo('logo.svg', 'svg')
  beforeEach(() => {
    objects.set(`${P}v0/logo.svg`, 'A')
    objects.set(`${P}draft/logo.svg`, 'B')
  })

  it('takes its files back to the draft folder, so the next publish keeps them', async () => {
    await restoreOldNames('brand', 0, old)
    expect(objects.get(`${P}draft/logo.svg`)).toBe('A')
  })

  it('leaves the files of an open draft alone', async () => {
    drafts = [{ id: 'draft' }]
    await restoreOldNames('brand', 0, old)
    expect(objects.get(`${P}draft/logo.svg`)).toBe('B')
  })
})
