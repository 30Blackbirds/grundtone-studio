import { beforeEach, describe, expect, it, vi } from 'vitest'
import { drawPost, postFile, type PostContent, type PostPictures } from './post-draw'
import { POST_SIZES } from './post-sizes'
import type { PostTheme } from './post-theme'

// What is asked of the canvas. How it looks is checked in a browser.
const did: string[] = []
const c = {
  font: '',
  fillStyle: '',
  globalAlpha: 1,
  textBaseline: '',
  fillRect: (...a: number[]) => did.push(`rect ${c.fillStyle} ${a.map(Math.round).join(' ')}`),
  beginPath: () => {},
  roundRect: () => {},
  fill: () => did.push(`round ${c.fillStyle}`),
  fillText: (text: string) => did.push(`text ${c.fillStyle} ${text}`),
  measureText: (text: string) => ({
    width: text.length * Number(/(\d+\.?\d*)px/.exec(c.font)![1]) * 0.5,
  }),
  drawImage: (image: { name: string }, ...a: number[]) =>
    did.push(`image ${image.name} ${a.map(Math.round).join(' ')}`),
}
const canvas = { width: 0, height: 0, getContext: () => c } as unknown as HTMLCanvasElement
const picture = (name: string, naturalWidth: number, naturalHeight: number) =>
  ({ name, naturalWidth, naturalHeight }) as unknown as HTMLImageElement

const font = { family: 'Inter', weight: 700 }
const theme: PostTheme = {
  grounds: { main: '#9a1b1b', light: '#ffffff', dark: '#111111' },
  fonts: { heading: font, line: font, button: font },
  corner: 0.5,
}
const post: PostContent = {
  template: 'plain',
  ground: 'main',
  heading: 'Friday',
  line: 'Doors',
  button: 'Buy',
}
const none: PostPictures = { logo: null, logoDark: null, photo: null }
const draw = (more: Partial<PostContent> = {}, pictures: Partial<PostPictures> = {}) =>
  drawPost(canvas, POST_SIZES.square, theme, { ...post, ...more }, { ...none, ...pictures })

beforeEach(() => {
  did.length = 0
})

describe('a post', () => {
  it('has the size of the file, the colours of the brand and text that can be read', () => {
    expect(draw()).toBe(true)
    expect([canvas.width, canvas.height]).toEqual([1080, 1080])
    expect(did).toEqual([
      'rect #9a1b1b 0 0 1080 1080',
      'round #ffffff',
      'text #9a1b1b Buy',
      'text #ffffff Friday',
      'text #ffffff Doors',
    ])
  })

  it('has dark text on a light background', () => {
    draw({ ground: 'light' })
    expect(did.at(-1)).toMatch(/^text #050409 /)
  })

  it('uses the main colour when the second is gone', () => {
    draw({ ground: 'second' })
    expect(did[0]).toMatch(/^rect #9a1b1b/)
  })

  it('says when the text does not fit', () => {
    expect(draw({ heading: 'x'.repeat(60) })).toBe(false)
  })

  it('leaves the main colour out of its own tones, and shows it on another background', () => {
    draw({ template: 'tones' })
    const own = did.filter((d) => d.startsWith('rect')).slice(1)
    expect(own.length).toBeGreaterThan(5)
    expect(own.some((d) => d.includes('#9a1b1b'))).toBe(false)
    did.length = 0
    draw({ template: 'tones', ground: 'dark' })
    expect(did.filter((d) => d.startsWith('rect')).some((d) => /#9a1b1b/i.test(d))).toBe(true)
  })

  it('fills the area with the middle of the picture', () => {
    draw({ template: 'picture' }, { photo: picture('photo', 2160, 2160) })
    expect(did).toContain('image photo 0 605 2160 950 0 0 1080 475')
  })
})

describe('the logo', () => {
  const logo = picture('logo', 300, 100)
  const logoDark = picture('dark', 300, 100)
  const images = () => did.filter((d) => d.startsWith('image')).map((d) => d.split(' ')[1])
  const plates = () => did.filter((d) => d === 'round #ffffff').length

  it('is the one for dark pages on a dark background only', () => {
    draw({}, { logo, logoDark })
    draw({ ground: 'light' }, { logo, logoDark })
    expect(images()).toEqual(['dark', 'logo'])
  })

  it('gets a light plate on a dark background when there is no other', () => {
    draw({ button: '' }, { logo })
    expect([images(), plates()]).toEqual([['logo'], 1])
    did.length = 0
    draw({ button: '', ground: 'light' }, { logo })
    expect([images(), plates()]).toEqual([['logo'], 0])
  })
})

describe('the file', () => {
  const sizes = (png: number, jpg: (quality: number) => number) =>
    ({
      toBlob: vi.fn((done: (b: unknown) => void, type: string, quality: number) =>
        done({ size: type === 'image/png' ? png : jpg(quality) }),
      ),
    }) as unknown as HTMLCanvasElement

  it('is a PNG when it is small enough', async () => {
    expect(
      await postFile(
        sizes(150, () => 1),
        150,
      ),
    ).toMatchObject({ type: 'png' })
  })

  it('is the best JPG that is small enough when the PNG is not', async () => {
    const { blob, type } = await postFile(
      sizes(151, (q) => q * 200),
      150,
    )
    expect([type, blob.size]).toEqual(['jpg', 150])
  })

  it('is never too large', async () => {
    await expect(
      postFile(
        sizes(999, () => 999),
        150,
      ),
    ).rejects.toThrow()
  })
})
