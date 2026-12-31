// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { computed, defineComponent, ref } from 'vue'
import { uiStubs } from '../tests/helpers/ui-stubs'
import CodeBlock from './CodeBlock.vue'
import ConnectCode from './ConnectCode.vue'
import InstallSnippet from './InstallSnippet.vue'

vi.stubGlobal('useCdnBase', () => computed(() => 'https://studio.example'))
vi.stubGlobal('useI18n', () => ({
  t: (key: string, params?: object) => (params ? `${key} ${JSON.stringify(params)}` : key),
  locale: ref('en'),
}))

const GTCodeBlock = defineComponent({
  props: ['code', 'copyLabel'],
  template: `<pre :aria-label="copyLabel">{{ code }}</pre>`,
})
const GTTabs = defineComponent({
  props: ['tabs'],
  template: `<div><b v-for="tab in tabs" :key="tab.id">{{ tab.label }}</b><slot /></div>`,
})
const GTTabPanel = defineComponent({
  props: ['id'],
  template: `<div :data-panel="id"><slot /></div>`,
})
const open = (props: InstanceType<typeof InstallSnippet>['$props']) =>
  mount(InstallSnippet, {
    props,
    global: { components: { ...uiStubs, CodeBlock, ConnectCode, GTCodeBlock, GTTabs, GTTabPanel } },
  })

describe('how to connect', () => {
  it('shows only the steps for the kind of the new app, with the key in them', () => {
    const w = open({ apiKey: 'pk_live_whole', kind: 'react' })
    expect(w.find('h2').text()).toContain('appKinds.react.label')
    expect(w.findAll('[data-panel]')).toHaveLength(0)
    expect(w.text()).toContain('install.steps.next')
    expect(w.text()).not.toContain('install.steps.nuxt')
    for (const code of w.findAll('pre')) expect(code.text()).toContain('/k/pk_live_whole/')
  })

  it('gives each copy button its own name', () => {
    const names = open({ apiKey: null, kind: 'vue' })
      .findAll('pre')
      .map((code) => code.attributes('aria-label'))
    expect(new Set(names).size).toBe(names.length)
  })

  it('lets me look at every kind when there is no new key, and says where the key goes', () => {
    const w = open({ apiKey: null })
    expect(w.findAll('[data-panel]').map((p) => p.attributes('data-panel'))).toEqual([
      'website',
      'vue',
      'react',
      'javascript',
    ])
    expect(w.find('[data-panel="vue"]').text()).toContain('install.steps.nuxt')
    expect(w.text()).toContain('/k/install.keyPlace/')
  })

  it('does not say that a test key waits for publishing', () => {
    expect(open({ apiKey: 'pk_test_whole', kind: 'vue', draft: true }).text()).toContain(
      'install.introTestKey',
    )
    expect(open({ apiKey: 'pk_live_whole', kind: 'vue' }).text()).toContain('install.introKey')
  })
})
