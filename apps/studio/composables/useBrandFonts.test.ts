// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import { h } from 'vue'
import type { Tokens } from '~~/server/lib/tokens'
import { useBrandFonts } from './useBrandFonts'

vi.mock('~~/utils/curated-font-css', () => ({ loadCuratedFont: () => Promise.resolve() }))

const waiting = new Map<string, () => void>()
class Face {
  constructor(
    public family: string,
    public src: string,
  ) {}

  load() {
    return new Promise((done) => waiting.set(/([a-z]+)-700/.exec(this.src)![1]!, () => done(this)))
  }
}
vi.stubGlobal('FontFace', Face)
const inPage = new Set<Face>()
Object.defineProperty(document, 'fonts', { value: inPage, configurable: true })

const font = (name: string) => {
  const slot = { source: 'custom', family: name, files: { 700: `fonts/heading-${name}-700.woff2` } }
  return { typography: { slots: { heading: slot } } } as unknown as Tokens
}
let fonts: ReturnType<typeof useBrandFonts>
const use = (name: string) =>
  mount(
    {
      props: ['tokens'],
      setup(props: { tokens: Tokens }) {
        fonts = useBrandFonts(
          () => 'p1',
          () => props.tokens,
        )
        return () => h('i')
      },
    },
    { props: { tokens: font(name) } },
  )
const inUse = () => [...inPage].map((f) => /([a-z]+)-700/.exec(f.src)![1])

beforeEach(() => {
  inPage.clear()
  waiting.clear()
})

it('ignores a font that comes after a newer choice, and waits for the newest', async () => {
  const page = use('first')
  let done = false
  void fonts.settled().then(() => (done = true))
  await page.setProps({ tokens: font('second') })
  waiting.get('first')!()
  await flushPromises()
  expect([inUse(), done]).toEqual([[], false])
  waiting.get('second')!()
  await flushPromises()
  expect([inUse(), done, fonts.loads.value]).toEqual([['second'], true, 1])
})

it('takes its fonts with it, also one that comes later', async () => {
  const page = use('first')
  waiting.get('first')!()
  await flushPromises()
  expect(inUse()).toEqual(['first'])
  await page.setProps({ tokens: font('second') })
  page.unmount()
  waiting.get('second')!()
  await flushPromises()
  expect(inUse()).toEqual([])
})
