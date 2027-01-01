// Code snippets for the public integration guide (/docs/install). Kept out of
// the page so the recommendation itself is unit-testable (riff
// li86nl1t62ayqy3q21vcck8y, AC-A5 from KH-981).
//
// SSR frameworks get the brand from a <link rel="stylesheet"> to
// /k/{key}/tokens.css in the server-rendered <head>: the tenant's CSS
// variables are then in place before first paint, with no client JavaScript.
// That is how Etude does it (server/plugins/brand-tokens.ts). The client
// plugin applies the brand only after JavaScript has run, so it is offered
// for single-page apps only.
//
// The code for each framework is also in examples/, where it is built and looked at
// in a browser. Change both: the unit test holds them together.
//
// The link must stay a <link>: the @font-face URLs inside tokens.css are
// relative and resolve against /k/{key}/, which an inlined <style> breaks.

import type { AppKind } from './app-kinds'
import { SDK_CONTRACT_MAJOR, SDK_CONTRACT_VERSION } from './sdk-contract'

export interface InstallSnippetInput {
  cdnBase: string
  sampleKey: string
}

export type InstallSnippetId =
  'scriptTag' | 'vue' | 'nuxt' | 'next' | 'react' | 'svelte' | 'angular'

/** Marks where a snippet's single-page-app alternative starts. */
export const SPA_ONLY_MARKER = 'SPA only'

/** The theme as a stylesheet: works on any page, without JavaScript. */
export const stylesheetLink = ({ cdnBase, sampleKey }: InstallSnippetInput) =>
  `<link rel="stylesheet"
      href="${cdnBase}/k/${sampleKey}/tokens.css" />`

export interface ConnectStep {
  /** Says where the code goes: `install.steps.{id}`. */
  id: 'head' | 'nuxt' | 'vueOnly' | 'next' | 'reactOnly' | 'entry'
  /** Only where it is the same file in every app made that way. */
  file?: string
  language: string
  code: string
}

/**
 * The code next to a key in Studio, for one kind of app: the key is already in it,
 * and nothing needs the client package, which cannot be installed from npm yet.
 */
export function connectSteps(kind: AppKind, input: InstallSnippetInput): ConnectStep[] {
  const css = `${input.cdnBase}/k/${input.sampleKey}/tokens.css`
  const page = (id: ConnectStep['id'], file?: string): ConnectStep => ({
    id,
    file,
    language: 'html',
    code: stylesheetLink(input),
  })
  const steps: Record<AppKind, ConnectStep[]> = {
    website: [page('head')],
    vue: [
      {
        id: 'nuxt',
        file: 'app.vue',
        language: 'vue',
        code: `<script setup lang="ts">
useHead({
  link: [{ rel: 'stylesheet', href: '${css}' }],
})
</script>`,
      },
      page('vueOnly', 'index.html'),
    ],
    react: [
      {
        id: 'next',
        file: 'app/layout.tsx',
        language: 'tsx',
        code: `export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="stylesheet" href="${css}" />
      </head>
      <body>{children}</body>
    </html>
  )
}`,
      },
      page('reactOnly', 'index.html'),
    ],
    javascript: [page('entry')],
  }
  return steps[kind]
}

/** Shows in a terminal what an app gets. */
export const curlSnippet = ({ cdnBase, sampleKey }: InstallSnippetInput) =>
  `curl ${cdnBase}/k/${sampleKey}/tokens.json`

/** Guide snippets that import the client package. */
export const NEEDS_PACKAGE: readonly InstallSnippetId[] = ['vue', 'react', 'svelte', 'angular']

export function installSnippets({
  cdnBase,
  sampleKey,
}: InstallSnippetInput): Record<InstallSnippetId, string> & { sri: string; mode: string } {
  return {
    scriptTag: `<script src="${cdnBase}/client/v${SDK_CONTRACT_MAJOR}.js"
        data-api-key="${sampleKey}"></script>
${stylesheetLink({ cdnBase, sampleKey })}`,
    vue: `// main.ts
import { createApp } from 'vue'
import { grundtone } from '@grundtone/saas-client'
import App from './App.vue'

createApp(App)
  .use(grundtone, {
    apiKey: '${sampleKey}',
    cdnBase: '${cdnBase}',
  })
  .mount('#app')`,
    nuxt: `<!-- app.vue — rendered on the server, so the stylesheet is in the
     server-rendered <head> and the brand is there before first paint -->
<script setup lang="ts">
const { grundtoneApiKey } = useRuntimeConfig().public

useHead({
  link: [
    {
      rel: 'stylesheet',
      href: \`${cdnBase}/k/\${encodeURIComponent(grundtoneApiKey)}/tokens.css\`,
    },
  ],
})
</script>

<!-- ${SPA_ONLY_MARKER} (ssr: false): a client plugin in plugins/grundtone.client.ts
     with nuxtApp.vueApp.use(grundtone, { apiKey, cdnBase }) also works, but the
     brand then arrives only after JavaScript has run. -->`,
    next: `// app/layout.tsx — rendered on the server, so the stylesheet is in the
// server-rendered <head> and the brand is there before first paint
export default function RootLayout({ children }: { children: React.ReactNode }) {
  const key = encodeURIComponent(process.env.NEXT_PUBLIC_GRUNDTONE_API_KEY ?? '')
  return (
    <html lang="en">
      <head>
        <link rel="stylesheet" href={\`${cdnBase}/k/\${key}/tokens.css\`} />
      </head>
      <body>{children}</body>
    </html>
  )
}`,
    react: `// src/main.tsx
import { createRoot } from 'react-dom/client'
import { loadByApiKey } from '@grundtone/saas-client'
import { App } from './App'

loadByApiKey({
  apiKey: '${sampleKey}',
  cdnBase: '${cdnBase}',
}).catch((err) => console.warn('grundtone init failed', err))

createRoot(document.getElementById('app')!).render(<App />)`,
    svelte: `// src/main.ts
import { mount } from 'svelte'
import { loadByApiKey } from '@grundtone/saas-client'
import App from './App.svelte'

loadByApiKey({
  apiKey: '${sampleKey}',
  cdnBase: '${cdnBase}',
}).catch((err) => console.warn('grundtone init failed', err))

mount(App, { target: document.getElementById('app')! })`,
    angular: `// src/main.ts
import { bootstrapApplication } from '@angular/platform-browser'
import { loadByApiKey } from '@grundtone/saas-client'
import { App } from './app'

loadByApiKey({
  apiKey: '${sampleKey}',
  cdnBase: '${cdnBase}',
}).catch((err) => console.warn('grundtone init failed', err))

bootstrapApplication(App).catch((err) => console.error(err))`,
    sri: `<script
  src="${cdnBase}/client/v${SDK_CONTRACT_VERSION}.js"
  integrity="sha384-<hash from ${cdnBase}/client/v${SDK_CONTRACT_VERSION}.js.sri>"
  crossorigin="anonymous"
  data-api-key="${sampleKey}"></script>`,
    mode: `app.use(grundtone, {
  apiKey: '${sampleKey}',
  cdnBase: '${cdnBase}',
  mode: 'auto',  // 'light' | 'dark' | 'auto' (follows the visitor's device)
})`,
  }
}
