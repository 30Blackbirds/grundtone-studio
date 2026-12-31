// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { MAX_POST_PICTURE_BYTES } from '~~/lib/limits'
import { checkPhoto, sizedSvg } from './post-picture'

const file = (head: string, size = 40, type = '') => {
  const bytes = new Uint8Array(size)
  bytes.set([...head].map((letter) => letter.charCodeAt(0)))
  return new File([bytes], 'photo.jpg', { type })
}

describe('a picture for a post', () => {
  it.each([
    ['JPG', '\xff\xd8\xff\xe0'],
    ['PNG', '\x89PNG\r\n\x1a\n'],
    ['WebP', 'RIFF\x10\x00\x00\x00WEBP'],
  ])('can be a %s', async (_name, head) => {
    expect(await checkPhoto(file(head))).toBeNull()
  })

  it.each([
    ['a GIF', 'GIF89a'],
    ['a sound in the same wrapping as WebP', 'RIFF\x10\x00\x00\x00WAVE'],
    ['an SVG', '<svg xmlns='],
    ['nothing', ''],
  ])('cannot be %s, whatever it is called', async (_name, head) => {
    expect(await checkPhoto(file(head, 40, 'image/jpeg'))).toBe('format')
  })

  it('can be 10 MB and no more', async () => {
    expect(await checkPhoto(file('\xff\xd8\xff', MAX_POST_PICTURE_BYTES))).toBeNull()
    expect(await checkPhoto(file('\xff\xd8\xff', MAX_POST_PICTURE_BYTES + 1))).toBe('too_large')
  })
})

describe('the size of an SVG', () => {
  const sized = (attributes: string) => {
    const svg = sizedSvg(`<svg xmlns="http://www.w3.org/2000/svg" ${attributes}><path/></svg>`)
    return ['width', 'height', 'viewBox'].map((n) => new RegExp(` ${n}="(.*?)"`).exec(svg)?.[1])
  }

  it('comes from its box', () => {
    expect(sized('viewBox="0 0 48 16"')).toEqual(['1200', '400', '0 0 48 16'])
    expect(sized('viewBox="0,0,10,20" width="100%" height="1em"')).toEqual([
      '600',
      '1200',
      '0,0,10,20',
    ])
  })

  it('comes from its sides when it has no box, and gets one', () => {
    expect(sized('width="48px" height="16"')).toEqual(['1200', '400', '0 0 48 16'])
  })

  it('is left alone when it says nothing', () => {
    expect(sized('width="100%"')).toEqual(['100%', undefined, undefined])
  })
})
