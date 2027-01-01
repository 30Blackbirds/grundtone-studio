import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect } from 'vitest'
import da from '../i18n/locales/da.json'
import en from '../i18n/locales/en.json'
import { APP_KINDS, type AppKind } from './app-kinds'
import {
  connectSteps,
  curlSnippet,
  installSnippets,
  NEEDS_PACKAGE,
  SPA_ONLY_MARKER,
} from './install-snippets'

const snippets = installSnippets({
  cdnBase: 'https://cdn.example.test',
  sampleKey: 'pk_live_<your-key>',
})

/** The part of a snippet before its single-page-app alternative, if any. */
const recommended = (code: string) => code.split(SPA_ONLY_MARKER)[0]

describe('integration guide: SSR frameworks get the brand in the server-rendered head', () => {
  it('Nuxt recommends a tokens.css link via useHead', () => {
    const code = recommended(snippets.nuxt)
    expect(code).toContain('useHead(')
    expect(code).toContain("rel: 'stylesheet'")
    expect(code).toContain(
      'https://cdn.example.test/k/${encodeURIComponent(grundtoneApiKey)}/tokens.css',
    )
  })

  it('Nuxt offers the client plugin only as the single-page-app alternative', () => {
    expect(snippets.nuxt).toContain(SPA_ONLY_MARKER)
    expect(recommended(snippets.nuxt)).not.toMatch(
      /grundtone\.client\.ts|defineNuxtPlugin|vueApp\.use/,
    )
    expect(snippets.nuxt.split(SPA_ONLY_MARKER)[1]).toContain('after JavaScript has run')
  })

  it('Next.js recommends a tokens.css link in the root layout, not the client loader', () => {
    expect(snippets.next).toContain('app/layout.tsx')
    expect(snippets.next).toContain(
      '<link rel="stylesheet" href={`https://cdn.example.test/k/${key}/tokens.css`} />',
    )
    expect(snippets.next).not.toContain('loadByApiKey')
  })

  it('the React snippet is for single-page apps and no longer points Next.js at the client loader', () => {
    expect(snippets.react).not.toMatch(/next\.?js|_app\.tsx/i)
  })

  it('points the script tags at the URLs /client serves: v1.js latest, v1.1.0.js pinned with SRI', () => {
    expect(snippets.scriptTag).toContain('<script src="https://cdn.example.test/client/v1.js"')
    expect(snippets.sri).toContain('src="https://cdn.example.test/client/v1.1.0.js"')
    expect(snippets.sri).toContain('https://cdn.example.test/client/v1.1.0.js.sri')
  })

  it('keeps the tokens.css link a <link>, never inlined as <style> (relative font URLs)', () => {
    for (const id of ['nuxt', 'next', 'scriptTag'] as const) {
      expect(snippets[id]).toContain('tokens.css')
      expect(snippets[id]).not.toContain('<style')
    }
  })
})

describe('the code next to a key', () => {
  const input = { cdnBase: 'https://studio.example', sampleKey: 'pk_live_whole' }
  const all = APP_KINDS.map((kind) => [kind, connectSteps(kind, input)] as const)

  it.each(all)('%s: has the key and the address of this Studio in every step', (_kind, steps) => {
    expect(steps.length).toBeGreaterThan(0)
    for (const { code } of steps) {
      expect(code).toContain('https://studio.example/k/pk_live_whole/tokens.css')
    }
  })

  it.each(all)(
    '%s: is offered because it needs no package, which cannot be had yet',
    (_k, steps) => {
      expect(steps.map((s) => s.code).join()).not.toMatch(/@grundtone\/|npm |import /)
    },
  )

  it.each(all)('%s: says where each piece goes, in both languages', (kind, steps) => {
    for (const texts of [da, en]) {
      expect(texts.appKinds[kind].label).toBeTruthy()
      for (const { id } of steps) expect(texts.install.steps[id]).toBeTruthy()
    }
  })

  it('has one step for each way an app of the kind can be made', () => {
    const files = (kind: AppKind) => connectSteps(kind, input).map((s) => [s.id, s.file])
    expect(files('website')).toEqual([['head', undefined]])
    expect(files('vue')).toEqual([
      ['nuxt', 'app.vue'],
      ['vueOnly', 'index.html'],
    ])
    expect(files('react')).toEqual([
      ['next', 'app/layout.tsx'],
      ['reactOnly', 'index.html'],
    ])
    expect(files('javascript')).toEqual([['entry', undefined]])
  })

  it('curl gets the values', () => {
    expect(curlSnippet(input)).toBe('curl https://studio.example/k/pk_live_whole/tokens.json')
  })
})

it('gives the address of this Studio wherever the package is used: it has none built in', () => {
  for (const code of [...NEEDS_PACKAGE.map((id) => snippets[id]), snippets.mode]) {
    expect(code).toContain("cdnBase: 'https://cdn.example.test'")
  }
})

describe('the guide shows the code of the examples, which are built and run', () => {
  // Only the text is compared here. That it works is for examples/check.mjs.
  const shown = installSnippets({
    cdnBase: 'https://studio.example',
    sampleKey: 'pk_live_<your-key>',
  })
  /** Without comments and indentation, which differ between a guide and a file. */
  const code = (text: string) =>
    text
      .replace(/<!--[\s\S]*?-->/g, '')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('//'))
      .join('\n')

  it.each([
    ['vue', 'vue/src/main.ts'],
    ['nuxt', 'nuxt/app/app.vue'],
    ['next', 'next/app/layout.tsx'],
    ['react', 'react/src/main.tsx'],
    ['svelte', 'svelte/src/main.ts'],
    ['angular', 'angular/src/main.ts'],
  ] as const)('%s', (id, file) => {
    const example = readFileSync(resolve(process.cwd(), '../../examples', file), 'utf8')
    expect(code(shown[id]).length).toBeGreaterThan(100)
    expect(code(example)).toContain(code(shown[id]))
  })
})

it('marks exactly the guide snippets that import the package', () => {
  const ids = ['scriptTag', 'vue', 'nuxt', 'next', 'react', 'svelte', 'angular'] as const
  expect(ids.filter((id) => snippets[id].includes("from '@grundtone/saas-client'"))).toEqual([
    ...NEEDS_PACKAGE,
  ])
})
