import { describe, it, expect } from 'vitest'
import { appSnippets, installSnippets, NEEDS_PACKAGE, SPA_ONLY_MARKER } from './install-snippets'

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
    expect(snippets.react).toContain('single-page app')
    expect(snippets.react).not.toMatch(/next\.?js|_app\.tsx/i)
  })

  it('points the script tags at the URLs /client serves: v1.js latest, v1.0.2.js pinned with SRI', () => {
    expect(snippets.scriptTag).toContain('<script src="https://cdn.example.test/client/v1.js"')
    expect(snippets.sri).toContain('src="https://cdn.example.test/client/v1.0.2.js"')
    expect(snippets.sri).toContain('https://cdn.example.test/client/v1.0.2.js.sri')
  })

  it('keeps the tokens.css link a <link>, never inlined as <style> (relative font URLs)', () => {
    for (const id of ['nuxt', 'next', 'scriptTag'] as const) {
      expect(snippets[id]).toContain('tokens.css')
      expect(snippets[id]).not.toContain('<style')
    }
  })
})

describe('the code next to a key', () => {
  const code = appSnippets({ cdnBase: 'https://studio.example', sampleKey: 'pk_live_whole' })

  it('has the stylesheet first, and the key and the address of this Studio in each', () => {
    expect(Object.keys(code)[0]).toBe('html')
    expect(code.html).toMatch(/^<link rel="stylesheet"/)
    for (const text of Object.values(code)) {
      expect(text).toContain('https://studio.example/k/pk_live_whole/tokens.')
    }
  })

  it('never needs the client package, which cannot be installed yet', () => {
    expect(Object.values(code).join()).not.toContain('@grundtone/')
  })
})

it('marks exactly the guide snippets that import the package', () => {
  const ids = ['scriptTag', 'vue', 'nuxt', 'next', 'react', 'svelte'] as const
  expect(ids.filter((id) => snippets[id].includes("from '@grundtone/saas-client'"))).toEqual([
    ...NEEDS_PACKAGE,
  ])
})
