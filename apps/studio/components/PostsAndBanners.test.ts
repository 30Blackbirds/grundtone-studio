// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref, type Ref } from 'vue'
import { GTAlert, GTButton, GTInput, GTRadioGroup, GTTextarea } from '@grundtone/vue'
import type { Tokens } from '~~/server/lib/tokens'
import { POST_SIZE_IDS } from '~~/utils/post-sizes'

// What the page says, draws and gives. happy-dom has no canvas, so the drawing is a
// stand-in here; it has its own test, and the pictures are looked at in a browser.

const kept = new Map<string, Ref<unknown>>()
vi.stubGlobal('useState', (key: string, init: () => unknown) => {
  if (!kept.has(key)) kept.set(key, ref(init()))
  return kept.get(key)
})
vi.stubGlobal('useI18n', () => ({
  t: (key: string, values?: object | number) =>
    typeof values === 'object' ? `${key} ${JSON.stringify(values)}` : key,
}))
const said = { success: vi.fn(), error: vi.fn() }
vi.stubGlobal('useToast', () => said)
Object.defineProperty(document, 'fonts', {
  value: { load: () => Promise.resolve([]), add: () => {}, delete: () => {} },
  configurable: true,
})

const drawn: {
  size: { w: number }
  theme: { grounds: { main: string } }
  post: { heading: string }
  pictures: { photo: unknown }
}[] = []
let tooLongFor = 0
let fileFails = false
let whileMaking = () => {}
/** The heading of each file. */
const made: string[] = []
vi.mock('~~/utils/post-draw', () => ({
  loadPostFonts: () => Promise.resolve(),
  drawPost: (_c: unknown, size: { w: number }, theme: never, post: never, pictures: never) => {
    drawn.push({ size, theme, post, pictures })
    return size.w !== tooLongFor
  },
  postFile: () => {
    made.push(drawn.at(-1)!.post.heading)
    whileMaking()
    return fileFails
      ? Promise.reject(new Error('no'))
      : Promise.resolve({ blob: new Blob(['x']), type: 'png' })
  },
}))
/** Pictures that take their time. */
const reading = new Map<string, Promise<unknown>>()
const fetched: string[] = []
let logoFails = false
let logoComes: Promise<unknown> | null = null
let photoIsWrong: string | null = null
vi.mock('~~/utils/post-picture', () => ({
  fetchPicture: (url: string) => {
    fetched.push(url)
    if (logoComes) return logoComes
    return logoFails ? Promise.reject(new Error('404')) : Promise.resolve({ naturalWidth: 1 })
  },
  checkPhoto: () => Promise.resolve(photoIsWrong),
  readPicture: (file: File) => reading.get(file.name) ?? Promise.resolve({ naturalWidth: 1 }),
}))
const saved: string[] = []
vi.mock('~~/utils/save-file', () => ({ saveFile: (_b: Blob, name: string) => saved.push(name) }))
const zipped: string[][] = []
vi.mock('~~/utils/zip', () => ({
  zip: (files: { name: string }[]) => {
    zipped.push(files.map((f) => f.name))
    return Promise.resolve(new Blob())
  },
}))

const PostsAndBanners = (await import('./PostsAndBanners.vue')).default

const settle = async () => {
  await flushPromises()
  await vi.advanceTimersByTimeAsync(100)
  await flushPromises()
}
async function open(props: object = {}) {
  const page = mount(PostsAndBanners, {
    props: {
      projectId: 'p1',
      brandName: 'Volbeat',
      slug: 'volbeat',
      tokens: { colors: { primary: '#9a1b1b' } } as unknown as Tokens,
      seeds: { primary: '#9a1b1b' },
      version: 3,
      hasDraft: false,
      ...props,
    },
    global: {
      components: { GTAlert, GTButton, GTInput, GTRadioGroup, GTTextarea },
      stubs: {
        AssetUpload: {
          name: 'AssetUpload',
          props: ['error'],
          emits: ['files'],
          template: '<i>{{ error }}</i>',
        },
      },
    },
  })
  await settle()
  const button = (label: string) => page.findAll('button').find((b) => b.text().startsWith(label))
  const choose = async (value: string) => {
    await page.find(`input[value="${value}"]`).setValue(true)
    await settle()
  }
  return { page, button, choose }
}

beforeEach(() => {
  vi.useFakeTimers()
  kept.clear()
  reading.clear()
  for (const list of [drawn, fetched, saved, zipped, made]) list.length = 0
  tooLongFor = 0
  fileFails = logoFails = false
  photoIsWrong = logoComes = null
  whileMaking = () => {}
  said.success.mockReset()
  said.error.mockReset()
})

describe('what the pictures look like', () => {
  it('says which version they use, and that the draft is not used', async () => {
    expect((await open()).page.text()).toContain('posts.fromLive {"version":3}')
    expect((await open({ hasDraft: true })).page.text()).toContain('posts.fromLiveNotDraft')
  })

  it('says so when the brand is not published', async () => {
    const { page } = await open({ version: null })
    expect(page.text()).toContain('posts.fromDraftBody')
    expect(page.text()).not.toContain('posts.fromLive')
  })

  it('follows the text, the template and the version', async () => {
    const { page, choose } = await open()
    expect(drawn).toHaveLength(9)
    await page.find('textarea').setValue('Smukfest')
    await settle()
    expect(drawn.at(-1)!.post).toMatchObject({ heading: 'Smukfest', template: 'plain' })
    await choose('tones')
    expect(drawn.at(-1)!.post).toMatchObject({ heading: 'Smukfest', template: 'tones' })
    await page.setProps({ seeds: { primary: '#0b5d3b' } })
    await settle()
    expect(drawn.at(-1)!.theme.grounds.main).toBe('#0b5d3b')
  })

  it('offers a second colour only when the brand has one', async () => {
    const values = async (seeds: object) =>
      (await open({ seeds })).page.findAll('input[type=radio]').map((r) => r.attributes('value'))
    expect(await values({ primary: '#9a1b1b' })).not.toContain('second')
    expect(await values({ primary: '#9a1b1b', secondary: '#1d6a72' })).toContain('second')
  })

  it('uses the main colour when the chosen second colour is gone', async () => {
    const { page, choose } = await open({ seeds: { primary: '#9a1b1b', secondary: '#1d6a72' } })
    await choose('second')
    expect(drawn.at(-1)!.post).toMatchObject({ ground: 'second' })
    await page.setProps({ seeds: { primary: '#9a1b1b' } })
    await settle()
    expect(drawn.at(-1)!.post).toMatchObject({ ground: 'main' })
  })

  it('are drawn again when the font of the brand is there', async () => {
    let arrive = () => {}
    vi.stubGlobal(
      'FontFace',
      class {
        load = () => new Promise((done) => (arrive = () => done(this)))
      },
    )
    const heading = { source: 'custom', family: 'Rock', fallbacks: ['humanist'] }
    const slots = { heading: { ...heading, weights: [700], files: { 700: 'fonts/a.woff2' } } }
    await open({ tokens: { typography: { slots } } })
    expect(drawn).toHaveLength(9)
    arrive()
    await settle()
    expect(drawn).toHaveLength(18)
  })

  it('says when a logo could not be loaded', async () => {
    const tokens = { assets: { logo: { file: 'logo.svg', type: 'svg' } } }
    expect((await open({ tokens })).page.text()).not.toContain('posts.logoMissing')
    logoFails = true
    expect((await open({ tokens })).page.text()).toContain('posts.logoMissing')
    expect(fetched[0]).toContain('logo.svg')
  })
})

it('keeps the text for the brand, and for no other', async () => {
  const first = await open()
  await first.page.find('textarea').setValue('Smukfest')
  first.page.unmount()
  const value = (p: Awaited<ReturnType<typeof open>>) => p.page.find('textarea').element.value
  expect(value(await open())).toBe('Smukfest')
  expect(value(await open({ projectId: 'p2' }))).toBe('preview.sample.event')
})

describe('downloading', () => {
  it('gives all sizes in one file with clear names', async () => {
    const { button } = await open()
    await button('posts.downloadAll {"count":9}')!.trigger('click')
    await settle()
    expect(saved).toEqual(['volbeat-posts.zip'])
    expect(zipped[0]).toHaveLength(9)
    expect(zipped[0]).toContain('volbeat-story-1080x1920.png')
    expect(said.success).toHaveBeenCalledOnce()
  })

  it.each(POST_SIZE_IDS.map((id, i) => [id, i] as const))('gives %s alone', async (id, i) => {
    const { page } = await open()
    await page.findAll('li button')[i]!.trigger('click')
    await settle()
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatch(new RegExp(`^volbeat-${id}-\\d+x\\d+\\.png$`))
  })

  it('names a size the text is too long for, and leaves it out', async () => {
    tooLongFor = 728
    const { page, button } = await open()
    expect(page.find('[role=status]').text()).toContain('posts.size.leaderboard')
    expect(page.find('.posts__item--leaderboard button').exists()).toBe(false)
    await button('posts.downloadAll {"count":8}')!.trigger('click')
    await settle()
    expect(zipped[0]).toHaveLength(8)
    expect(zipped[0]!.join()).not.toContain('leaderboard')
    tooLongFor = 0
    await page.find('textarea').setValue('Short')
    await settle()
    expect(page.find('[role=status]').text()).toBe('')
    expect(button('posts.downloadAll {"count":9}')).toBeDefined()
  })

  it('has what is written now, not what is on the screen', async () => {
    const { page, button } = await open()
    await page.find('textarea').setValue('Just written')
    await button('posts.downloadAll')!.trigger('click')
    await flushPromises()
    expect(made).toEqual(Array(9).fill('Just written'))
  })

  it('leaves out a size that what is written now is too long for', async () => {
    const { button } = await open()
    tooLongFor = 728
    await button('posts.downloadAll')!.trigger('click')
    await settle()
    expect(zipped[0]).toHaveLength(8)
  })

  it('waits for the logo', async () => {
    let arrive = () => {}
    logoComes = new Promise((done) => (arrive = done as () => void))
    const { button } = await open({ tokens: { assets: { logo: { file: 'logo.svg' } } } })
    await button('posts.downloadAll')!.trigger('click')
    await settle()
    expect(made).toEqual([])
    arrive()
    await settle()
    expect(made).toHaveLength(9)
  })

  it('stops without a word when the person leaves', async () => {
    fileFails = true
    const { page, button } = await open()
    whileMaking = () => page.unmount()
    await button('posts.downloadAll')!.trigger('click')
    await settle()
    expect(made).toHaveLength(1)
    expect(said.error).not.toHaveBeenCalled()
    fileFails = false
    const again = await open()
    whileMaking = () => again.page.unmount()
    await again.button('posts.downloadAll')!.trigger('click')
    await settle()
    expect([made.length, saved, said.success.mock.calls]).toEqual([2, [], []])
  })

  it('is not started by Enter in a field', async () => {
    const { page, choose } = await open()
    await choose('picture')
    page.findComponent({ name: 'AssetUpload' }).vm.$emit('files', [new File(['x'], 'a.jpg')], [])
    await settle()
    const types = page.findAll('form button').map((b) => b.attributes('type'))
    expect(types).toEqual(['button', 'button'])
  })

  it('says when it failed', async () => {
    fileFails = true
    const { button } = await open()
    await button('posts.downloadAll')!.trigger('click')
    await settle()
    expect(said.error).toHaveBeenCalledWith('posts.downloadFailed')
    expect(saved).toEqual([])
  })
})

describe('the picture', () => {
  const send = async (page: Awaited<ReturnType<typeof open>>['page'], files: unknown[]) => {
    page.findComponent({ name: 'AssetUpload' }).vm.$emit('files', files, files.length ? [] : [1])
    await settle()
  }

  it('is asked for before a download', async () => {
    const { page, button, choose } = await open()
    await choose('picture')
    expect(page.text()).toContain('posts.needsPhoto')
    expect(page.findAll('li button')).toHaveLength(0)
    expect(button('posts.downloadAll')).toBeUndefined()
    await send(page, [new File(['x'], 'a.jpg')])
    expect(page.text()).not.toContain('posts.needsPhoto')
    expect(button('posts.downloadAll')).toBeDefined()
    await button('posts.photoRemove')!.trigger('click')
    await settle()
    expect(page.text()).toContain('posts.needsPhoto')
  })

  it('is refused with the reason, and the one before is kept', async () => {
    const { page, choose } = await open()
    await choose('picture')
    await send(page, [new File(['x'], 'a.jpg')])
    photoIsWrong = 'format'
    await send(page, [new File(['x'], 'b.jpg')])
    expect(page.text()).toContain('posts.photoFormat')
    await send(page, [])
    expect(page.text()).toContain('posts.photoTooLarge')
    expect(page.text()).not.toContain('posts.needsPhoto')
  })

  it('is the last one chosen, also when an earlier one is ready later', async () => {
    const { page, choose } = await open()
    await choose('picture')
    let finish = (_: unknown) => {}
    reading.set('large.jpg', new Promise((done) => (finish = done)))
    reading.set('small.jpg', Promise.resolve({ name: 'small' }))
    await send(page, [new File(['x'], 'large.jpg')])
    await send(page, [new File(['x'], 'small.jpg')])
    finish({ name: 'large' })
    await settle()
    expect(drawn.at(-1)!.pictures.photo).toEqual({ name: 'small' })
  })

  it('does not come back when it was removed while another was read', async () => {
    const { page, button, choose } = await open()
    await choose('picture')
    await send(page, [new File(['x'], 'a.jpg')])
    let finish = (_: unknown) => {}
    reading.set('large.jpg', new Promise((done) => (finish = done)))
    await send(page, [new File(['x'], 'large.jpg')])
    await button('posts.photoRemove')!.trigger('click')
    finish({ name: 'large' })
    await settle()
    expect(page.text()).toContain('posts.needsPhoto')
  })
})
