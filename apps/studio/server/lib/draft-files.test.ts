import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TOKENS } from './tokens'

let draft: { tokens: unknown } | null
vi.mock('./token-source', () => ({ loadTokenSource: async () => draft }))
vi.mock('./storage', () => ({
  paths: () => ({ draftAsset: (name: string) => `draft/${name}` }),
  getObjectAsBuffer: async (key: string) => Buffer.from(key),
}))

const { draftFile } = await import('./draft-files')
const read = async (file: string) => (await draftFile('p1', file))?.toString()

const LOGO = 'logo-0123456789abcdef.svg'
const withFiles = {
  ...DEFAULT_TOKENS,
  assets: { logo: { file: LOGO, type: 'svg' } },
  typography: {
    ...DEFAULT_TOKENS.typography,
    slots: {
      heading: { source: 'curated', family: 'Inter', weights: [400], fallbacks: ['humanist'] },
      body: {
        source: 'custom',
        family: 'Asp',
        weights: [400],
        fallbacks: ['humanist'],
        files: { 400: 'fonts/body-asp-400-0123456789abcdef.woff2' },
      },
    },
  },
}

beforeEach(() => {
  draft = { tokens: withFiles }
})

describe('a file of the draft', () => {
  it('is not there when there is no draft, so the published one can be used', async () => {
    draft = null
    expect(await draftFile('p1', 'tokens.css')).toBeUndefined()
  })

  it('has the draft in both token files', async () => {
    draft = {
      tokens: { ...withFiles, colors: { ...DEFAULT_TOKENS.colors, primary: '#123456' } },
    }
    expect(JSON.parse((await read('tokens.json'))!).colors.primary).toBe('#123456')
    expect(await read('tokens.css')).toContain('#123456')
  })

  it('has the uploaded logo, also on the address that never changes', async () => {
    expect(await read(LOGO)).toBe(`draft/${LOGO}`)
    expect(await read('logo.svg')).toBe(`draft/${LOGO}`)
    expect(await draftFile('p1', 'logo.png')).toBeNull()
  })

  it('gives the logo where the draft has no icon or dark logo, and its own where it has', async () => {
    expect(await read('favicon.svg')).toBe(`draft/${LOGO}`)
    expect(await read('logo-dark.svg')).toBe(`draft/${LOGO}`)
    const favicon = 'favicon-0123456789abcdef.png'
    draft = {
      tokens: { ...withFiles, assets: { favicon: { file: favicon, type: 'png' } } },
    }
    expect(await read('favicon.png')).toBe(`draft/${favicon}`)
    expect(await read('app-icon.png')).toBe(`draft/${favicon}`)
    expect(await draftFile('p1', 'logo-dark.svg')).toBeNull()
  })

  it('has uploaded fonts, and those from the list that are not in the brand folder yet', async () => {
    expect(await read('fonts/body-asp-400-0123456789abcdef.woff2')).toMatch(/^draft\/fonts\/body/)
    const curated = await draftFile('p1', 'fonts/heading-inter-400.woff2')
    expect(curated!.slice(0, 4).toString()).toBe('wOF2')
  })

  it('every font the stylesheet points at can be fetched', async () => {
    const css = (await read('tokens.css'))!
    const fonts = [...css.matchAll(/url\(['"]?([^'")]+)/g)].map((m) => m[1]!.replace(/^\.\//, ''))
    expect(fonts).toHaveLength(2)
    for (const font of fonts) expect(await draftFile('p1', font)).toBeTruthy()
  })

  it('says no to what the draft does not have, so a removed logo does not come back', async () => {
    draft = { tokens: DEFAULT_TOKENS }
    expect(await draftFile('p1', 'logo.svg')).toBeNull()
    expect(await draftFile('p1', LOGO)).toBeNull()
    expect(await draftFile('p1', 'fonts/heading-inter-400.woff2')).toBeNull()
  })
})
