import { MAX_ASSET_BYTES } from '~~/lib/limits'
import { describe, expect, it } from 'vitest'
import {
  assetContentType,
  fixedAddresses,
  fontFileName,
  hashedName,
  referencedAssets,
  validateFontUpload,
  validateIconUpload,
  validateLogoUpload,
} from './asset-upload'
import { PICTURE_NAME, PICTURES } from '~~/utils/brand-files'
import { tokensSchema } from './tokens'

const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
const WOFF2_HEADER = Buffer.concat([Buffer.from('wOF2', 'ascii'), Buffer.alloc(16)])

describe('validateLogoUpload', () => {
  it('accepts PNG by magic bytes regardless of claimed name', () => {
    const res = validateLogoUpload(PNG_HEADER)
    expect(res).toMatchObject({ ok: true, type: 'png', contentType: 'image/png' })
  })

  it('accepts SVG and returns the SANITIZED body', () => {
    const res = validateLogoUpload(
      Buffer.from('<svg onload="alert(1)"><script>x()</script><rect/></svg>'),
    )
    expect(res.ok).toBe(true)
    if (res.ok && res.type === 'svg') {
      expect(res.body).not.toContain('script')
      expect(res.body).not.toContain('onload')
      expect(res.body).toContain('<rect/>')
    }
  })

  it('rejects oversize uploads at the 512KB cap', () => {
    const big = Buffer.concat([PNG_HEADER, Buffer.alloc(MAX_ASSET_BYTES)])
    expect(validateLogoUpload(big)).toEqual({ ok: false, error: 'too_large' })
  })

  it('rejects non-svg/png content (magic bytes, not extension)', () => {
    expect(validateLogoUpload(Buffer.from('GIF89a...'))).toEqual({
      ok: false,
      error: 'unsupported_format',
    })
    expect(validateLogoUpload(Buffer.from('<!doctype html><html>x</html>'))).toEqual({
      ok: false,
      error: 'unsupported_format',
    })
  })
})

describe('validateFontUpload', () => {
  it('accepts woff2 by magic bytes', () => {
    expect(validateFontUpload(WOFF2_HEADER)).toMatchObject({ ok: true, contentType: 'font/woff2' })
  })

  it('rejects ttf/otf/renamed files', () => {
    expect(validateFontUpload(Buffer.from([0x00, 0x01, 0x00, 0x00, 0x00]))).toEqual({
      ok: false,
      error: 'unsupported_format',
    })
  })

  it('rejects oversize fonts', () => {
    const big = Buffer.concat([WOFF2_HEADER, Buffer.alloc(MAX_ASSET_BYTES)])
    expect(validateFontUpload(big)).toEqual({ ok: false, error: 'too_large' })
  })
})

describe('fontFileName', () => {
  it('slugs family names into schema-valid references', () => {
    expect(fontFileName('Asp Grotesk', 400)).toBe('fonts/asp-grotesk-400.woff2')
    expect(fontFileName('Asp Grotesk', 400, 'body')).toBe('fonts/body-asp-grotesk-400.woff2')
    expect(fontFileName('Asp Grotesk', 400, 'heading')).toBe('fonts/heading-asp-grotesk-400.woff2')
    // æ/ø har ingen NFKD-dekomposition og droppes; å → a + ring → 'a'
    expect(fontFileName('Æøå Sans! 2.0', 700)).toBe('fonts/a-sans-2-0-700.woff2')
  })

  it('always matches the tokens-schema fontFile pattern', () => {
    const pattern = /^fonts\/[a-z0-9-]+\.woff2$/
    for (const name of ['---', '!!!', '日本語フォント', 'x'.repeat(200)]) {
      expect(fontFileName(name, 400)).toMatch(pattern)
    }
  })
})

describe('hashedName', () => {
  it('gives another file another name, and the same file the same name', () => {
    expect(hashedName('logo.svg', 'A')).toBe('logo-559aead08264d579.svg')
    expect(hashedName('logo.svg', 'A')).toBe(hashedName('logo.svg', Buffer.from('A')))
    expect(hashedName('logo.svg', 'A')).not.toBe(hashedName('logo.svg', 'B'))
  })

  it.each([
    ['logo.svg', 'image/svg+xml'],
    ['logo.png', 'image/png'],
    ['logo-dark.svg', 'image/svg+xml'],
    ['favicon.png', 'image/png'],
    ['app-icon.svg', 'image/svg+xml'],
    [fontFileName('x'.repeat(200), 700, 'heading'), 'font/woff2'],
  ])('is a name the theme accepts and Studio serves: %s', (name, type) => {
    const file = hashedName(name, 'content')
    expect(assetContentType(file)).toBe(type)
    const kind = PICTURES.find((k) => name.startsWith(`${PICTURE_NAME[k]}.`))
    const tokens = kind
      ? { assets: { [kind]: { file, type: file.slice(-3) } } }
      : {
          typography: {
            slots: {
              heading: {
                source: 'custom',
                family: 'X',
                weights: [700],
                files: { '700': file },
                fallbacks: ['humanist'],
              },
            },
          },
        }
    expect(tokensSchema.safeParse(tokens).success).toBe(true)
  })

  it('takes no other name for a picture', () => {
    for (const file of [
      'icon.svg',
      'favicon.ico',
      'logo-dark-1.svg',
      'logo-abc.svg',
      'logo-.svg',
      'logo-0123456789ABCDEF.svg',
      'logo.gif',
    ]) {
      expect(assetContentType(file)).toBeNull()
    }
  })
})

describe('referencedAssets (publish-promoveringen, to-slot)', () => {
  it('has the files of the font for code', () => {
    const mono = {
      source: 'custom' as const,
      family: 'X',
      weights: [400 as const],
      files: { '400': 'fonts/mono-x-400.woff2' },
      fallbacks: ['monospace' as const],
    }
    expect(referencedAssets({ typography: { slots: { mono } } })).toMatchObject([
      { name: 'fonts/mono-x-400.woff2' },
    ])
  })

  it('collects logo + custom font files across BOTH slots with content types', () => {
    const refs = referencedAssets({
      assets: { logo: { file: 'logo.svg', type: 'svg' } },
      typography: {
        slots: {
          heading: {
            source: 'custom',
            family: 'X',
            weights: [700],
            files: { '700': 'fonts/heading-x-700.woff2' },
            fallbacks: ['humanist'],
          },
          body: {
            source: 'custom',
            family: 'Y',
            weights: [400],
            files: { '400': 'fonts/body-y-400.woff2' },
            fallbacks: ['humanist'],
          },
        },
      },
    })
    expect(refs).toEqual([
      { name: 'logo.svg', contentType: 'image/svg+xml' },
      { name: 'fonts/heading-x-700.woff2', contentType: 'font/woff2' },
      { name: 'fonts/body-y-400.woff2', contentType: 'font/woff2' },
    ])
  })

  it('returns nothing for curated slots and asset-less tokens', () => {
    expect(referencedAssets({})).toEqual([])
    expect(
      referencedAssets({
        typography: {
          slots: {
            body: { source: 'curated', family: 'Inter', weights: [400], fallbacks: ['humanist'] },
          },
        },
      }),
    ).toEqual([])
  })

  it('collects all four pictures', () => {
    const assets = {
      logo: { file: 'logo.svg', type: 'svg' },
      logoDark: { file: 'logo-dark.png', type: 'png' },
      favicon: { file: 'favicon.svg', type: 'svg' },
      appIcon: { file: 'app-icon.png', type: 'png' },
    } as const
    expect(referencedAssets({ assets }).map((a) => a.name)).toEqual(
      Object.values(assets).map((a) => a.file),
    )
  })

  it('maps png logo content type', () => {
    expect(referencedAssets({ assets: { logo: { file: 'logo.png', type: 'png' } } })).toEqual([
      { name: 'logo.png', contentType: 'image/png' },
    ])
  })
})

describe('validateIconUpload', () => {
  const png = (width: number, height = width) => {
    const data = Buffer.alloc(33)
    PNG_HEADER.copy(data)
    data.write('IHDR', 12, 'latin1')
    data.writeUInt32BE(width, 16)
    data.writeUInt32BE(height, 20)
    return data
  }
  const svg = (attributes: string) =>
    Buffer.from(`<?xml version="1.0"?><svg ${attributes}><g/></svg>`)

  it('takes a square PNG from the smallest size and up', () => {
    expect(validateIconUpload(png(48), 'favicon')).toMatchObject({ ok: true, type: 'png' })
    expect(validateIconUpload(png(512), 'appIcon')).toMatchObject({ ok: true })
    expect(validateIconUpload(png(47), 'favicon')).toEqual({
      ok: false,
      error: 'too_small',
      min: 48,
      width: 47,
      height: 47,
    })
    expect(validateIconUpload(png(511), 'appIcon')).toMatchObject({ error: 'too_small', min: 512 })
  })

  it('says the real size of a picture that is not square', () => {
    expect(validateIconUpload(png(90, 60), 'favicon')).toEqual({
      ok: false,
      error: 'not_square',
      width: 90,
      height: 60,
    })
    expect(validateIconUpload(png(512, 511), 'appIcon')).toMatchObject({ error: 'not_square' })
    expect(validateIconUpload(svg('viewBox="0 0 24 12"'), 'favicon')).toMatchObject({
      error: 'not_square',
      width: 24,
      height: 12,
    })
  })

  it('takes a square SVG of any size, also one a drawing program rounded', () => {
    for (const attributes of [
      'viewBox="0 0 24 24"',
      "viewBox='0,0,23.99,24'",
      'width="16px" height="16px"',
      'width="100%" height="40" viewBox="-5 -5 10 10"',
      'stroke-width="3" width="8" height="8"',
    ]) {
      expect(validateIconUpload(svg(attributes), 'appIcon'), attributes).toMatchObject({ ok: true })
    }
  })

  it('refuses what it cannot measure, and what is not a picture', () => {
    const refused = { ok: false, error: 'unsupported_format' }
    expect(validateIconUpload(svg('fill="red"'), 'favicon')).toEqual(refused)
    expect(validateIconUpload(svg('width="50%" height="50%"'), 'favicon')).toEqual(refused)
    expect(validateIconUpload(PNG_HEADER, 'favicon')).toEqual(refused)
    const other = png(64)
    other.write('IDAT', 12, 'latin1')
    expect(validateIconUpload(other, 'favicon')).toEqual(refused)
    expect(validateIconUpload(Buffer.from('GIF89a'), 'favicon')).toEqual(refused)
  })

  it('cleans an SVG as it does for a logo', () => {
    const picture = validateIconUpload(
      Buffer.from('<svg viewBox="0 0 9 9" onload="x()"><script>x()</script></svg>'),
      'favicon',
    )
    expect(picture.ok && String(picture.body)).toBe('<svg viewBox="0 0 9 9"></svg>')
  })

  it('is quick with a file made to be slow', () => {
    const start = performance.now()
    validateIconUpload(Buffer.from('<svg '.repeat(100_000)), 'favicon')
    validateIconUpload(Buffer.from(`<svg ${'viewBox '.repeat(60_000)}>`), 'favicon')
    expect(performance.now() - start).toBeLessThan(2000)
  })
})

describe('fixedAddresses', () => {
  const logo = { file: 'logo-0123456789abcdef.svg', type: 'svg' } as const
  const favicon = { file: 'favicon-0123456789abcdef.png', type: 'png' } as const
  const map = (assets: object) =>
    Object.fromEntries(fixedAddresses({ assets }).map((a) => [a.address, a.file]))

  it('gives the logo for every picture the brand has not got', () => {
    expect(map({ logo })).toEqual({
      'logo.svg': logo.file,
      'logo-dark.svg': logo.file,
      'favicon.svg': logo.file,
      'app-icon.svg': logo.file,
    })
  })

  it('gives the favicon before the logo as app icon, and never an icon as logo', () => {
    expect(map({ logo, favicon })).toMatchObject({
      'favicon.png': favicon.file,
      'app-icon.png': favicon.file,
      'logo-dark.svg': logo.file,
    })
    expect(map({ favicon })).toEqual({ 'favicon.png': favicon.file, 'app-icon.png': favicon.file })
    expect(map({})).toEqual({})
  })
})
