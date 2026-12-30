// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { GTAlert, GTButton, GTCheckbox, GTDetails, GTEmptyState, GTTextarea } from '@grundtone/vue'
import { ref } from 'vue'
import { generate } from '@grundtone-studio/palette'
import type { Tokens } from '~~/server/lib/tokens'
import PublishReview from './PublishReview.vue'
import TokenChangeList from './TokenChangeList.vue'

// The real Grundtone fields, because what is measured is what a person can press.
// Not measured: how it looks, and what the server does with it (publish.post.test.ts).

const send = vi.fn()
vi.stubGlobal('$fetch', (...args: unknown[]) => send(...args))
vi.stubGlobal('navigateTo', vi.fn())
vi.stubGlobal('useI18n', () => ({
  t: (key: string, values?: object) => (values ? `${key} ${JSON.stringify(values)}` : key),
  te: () => true,
  locale: ref('en'),
}))

const theme = (primary: string, more: object = {}): Tokens =>
  ({ colors: { ...generate({ primary }, 'light'), ...more } }) as Tokens
const LIVE = { version: 3, tokens: theme('#0059b3') }
const GOOD = { revision: 'r1', tokens: theme('#0059b3', { surface: '#fafafa' }) }
const POOR = { revision: 'r2', tokens: theme('#0059b3', { text: '#cccccc' }) }

function open(props: object = {}) {
  return mount(PublishReview, {
    attachTo: document.body,
    props: {
      projectId: 'p1',
      team: 'blackhearts',
      base: '/orgs/blackhearts/projects/volbeat',
      live: LIVE,
      draft: GOOD,
      canEdit: true,
      ...props,
    },
    global: {
      components: {
        GTAlert,
        GTButton,
        GTCheckbox,
        GTDetails,
        GTEmptyState,
        GTTextarea,
        TokenChangeList,
      },
      stubs: {
        NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
        ThemeSample: { props: ['caption'], template: '<figure>{{ caption }}</figure>' },
        BrandLimit: { props: ['limit'], template: '<p>limit {{ limit }}</p>' },
      },
    },
  })
}
type Page = ReturnType<typeof open>
const submit = async (w: Page) => {
  await w.get('form').trigger('submit')
  await flushPromises()
}
const failWith = (data: object) => send.mockRejectedValue({ data: { data } })
const bodies = () => send.mock.calls.map(([, o]) => (o as { body: object }).body)

beforeEach(() => {
  send.mockReset().mockResolvedValue({ version: 4 })
  document.body.innerHTML = ''
})

describe('what is shown', () => {
  it('has live next to the draft, and every change', () => {
    const w = open()
    expect(w.findAll('figure').map((f) => f.text())).toEqual([
      'publish.live {"version":3}',
      'publish.draft',
    ])
    expect(w.text()).toContain('tokens.color.surface')
    expect(w.text()).toContain('publish.changes {"n":1}')
  })

  it('says that nothing is published yet, the first time', () => {
    const w = open({ live: null })
    expect(w.text()).toContain('publish.first')
    expect(w.findAll('figure')).toHaveLength(1)
  })

  it('folds a long list of changes, and not a short one', () => {
    const folded = (w: Page) => w.findComponent(GTDetails).exists()
    expect(folded(open())).toBe(false)
    expect(folded(open({ draft: { revision: 'r', tokens: theme('#9a1b1b') } }))).toBe(true)
  })

  it('has nothing to publish when the draft is what is live', async () => {
    const w = open({ draft: { revision: 'r', tokens: LIVE.tokens } })
    expect(w.text()).toContain('publish.same')
    expect(w.get('button[type=submit]').attributes('disabled')).toBeDefined()
    await submit(w)
    expect(send).not.toHaveBeenCalled()
  })

  it('tells a person who may only look why there is no button', () => {
    const w = open({ canEdit: false })
    expect(w.text()).toContain('publish.editorOnly')
    expect(w.find('form').exists()).toBe(false)
    expect(w.findAll('figure')).toHaveLength(2)
  })

  it('has a way back when there is no draft', () => {
    expect(open({ draft: null }).text()).toContain('publish.noDraft')
  })
})

describe('text that is hard to read', () => {
  it('names the two colours, the contrast and a colour that works, with a link to it', () => {
    const w = open({ draft: POOR })
    expect(w.text()).toContain('"fg":"tokens.color.text","bg":"tokens.color.background"')
    expect(w.text()).toContain('publish.ratio {"ratio":"1.6","needs":4.5}')
    expect(w.text()).toMatch(/publish\.fix \{"color":"#[0-9a-f]{6}","name":"tokens\.color\.text"\}/)
    expect(w.get('.publish-poor a').attributes('href')).toBe(
      '/orgs/blackhearts/projects/volbeat/theme?color=text&mode=base',
    )
  })

  it('asks for a tick, goes to it, and then publishes', async () => {
    const w = open({ draft: POOR })
    await submit(w)
    expect(send).not.toHaveBeenCalled()
    expect(w.text()).toContain('publish.acceptFirst')
    expect(document.activeElement).toBe(w.get('input[type=checkbox]').element)

    await w.get('input[type=checkbox]').setValue(true)
    await submit(w)
    expect(bodies()).toEqual([{ note: '', revision: 'r2', acceptPoorContrast: true }])
  })

  it('has no tick when all text can be read', async () => {
    const w = open()
    expect(w.find('input[type=checkbox]').exists()).toBe(false)
    await submit(w)
    expect(bodies()).toEqual([{ note: '', revision: 'r1', acceptPoorContrast: false }])
  })

  it('asks again when the draft is another one', async () => {
    const w = open({ draft: POOR })
    await w.get('input[type=checkbox]').setValue(true)
    await w.setProps({ draft: { ...POOR, revision: 'r3' } })
    await submit(w)
    expect(send).not.toHaveBeenCalled()
  })
})

describe('publishing', () => {
  it('sends the note, and says which version is live', async () => {
    const w = open()
    await w.get('textarea').setValue('New colour for spring')
    await submit(w)
    expect(bodies()[0]).toMatchObject({ note: 'New colour for spring' })
    expect(w.emitted('published')).toHaveLength(1)
    expect(w.text()).toContain('publish.done {"version":4}')
    expect(document.activeElement?.id).toBe('publish-title')
  })

  it('sends once for two quick presses', async () => {
    const w = open()
    void w.get('form').trigger('submit')
    await submit(w)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('keeps a note that is too long, and says so', async () => {
    const w = open()
    await w.get('textarea').setValue('a'.repeat(501))
    await submit(w)
    expect(send).not.toHaveBeenCalled()
    expect(w.text()).toContain('publish.noteLong {"max":500}')
    expect(w.get('textarea').element.value).toHaveLength(501)
  })

  it('keeps the note when it fails', async () => {
    const w = open()
    send.mockRejectedValue(new Error('down'))
    await w.get('textarea').setValue('New colour for spring')
    await submit(w)
    expect(w.text()).toContain('project.publishFailed')
    expect(w.get('textarea').element.value).toBe('New colour for spring')
    expect(w.emitted('published')).toBeUndefined()
  })

  it('asks to look again when somebody changed the draft, and keeps the note', async () => {
    const w = open()
    failWith({ code: 'draft_changed' })
    await w.get('textarea').setValue('New colour for spring')
    await submit(w)
    expect(w.text()).toContain('publish.outdated')
    expect(w.get('button[type=submit]').attributes('disabled')).toBeDefined()
    await w
      .findAll('button')
      .find((b) => b.text() === 'publish.showNew')!
      .trigger('click')
    expect(w.emitted('reload')).toHaveLength(1)

    await w.setProps({ draft: { ...GOOD, revision: 'r9' } })
    expect(w.text()).not.toContain('publish.outdated')
    expect(w.get('textarea').element.value).toBe('New colour for spring')
  })

  it('does not lock when the new draft is here before the answer', async () => {
    const w = open()
    let answer!: (e: unknown) => void
    send.mockReturnValueOnce(new Promise((_, no) => (answer = no)))
    await w.get('form').trigger('submit')
    await w.setProps({ draft: { ...GOOD, revision: 'r9' } })
    answer({ data: { data: { code: 'draft_changed' } } })
    await flushPromises()
    expect(w.text()).toContain('publish.outdated')
    await submit(w)
    expect(bodies().at(-1)).toMatchObject({ revision: 'r9' })
    expect(w.text()).toContain('publish.done')
  })

  it('shows the limit on live brands as a limit', async () => {
    const w = open({ live: null })
    failWith({ code: 'brand_quota_exceeded', limit: 1 })
    await submit(w)
    expect(w.text()).toContain('limit 1')
    expect(w.text()).not.toContain('project.publishFailed')
  })
})
