<script setup lang="ts">
  import { installSnippets } from '~~/utils/install-snippets'

  const props = defineProps<{ apiKey: string | null }>()
  const { t } = useI18n()

  // One source with the guide (KH-1178).
  const cdnBase = useCdnBase()

  const sampleKey = computed(() => props.apiKey ?? 'pk_live_<your-key>')

  const snippets = computed(() => ({
    // From the shared guide snippets, so the SDK URL has one source: the
    // contract constant (KH-857). The docs page renders the same string.
    scriptTag: installSnippets({ cdnBase: cdnBase.value, sampleKey: sampleKey.value }).scriptTag,
    vuePlugin: `import { grundtone } from '@grundtone/saas-client'

app.use(grundtone, { apiKey: '${sampleKey.value}' })`,
    programmatic: `import { loadByApiKey } from '@grundtone/saas-client'

await loadByApiKey({ apiKey: '${sampleKey.value}' })`,
    curl: `curl ${cdnBase.value}/k/${sampleKey.value}/tokens.json`,
  }))

  const LANGUAGES: Record<string, string> = {
    scriptTag: 'html',
    vuePlugin: 'ts',
    programmatic: 'ts',
    curl: 'sh',
  }

  // Only where the code has one file it belongs in; curl goes in a terminal.
  const FILENAMES: Record<string, string | undefined> = {
    scriptTag: 'index.html',
    vuePlugin: 'main.ts',
  }
</script>

<template>
  <section class="flex flex-col gap-4">
    <header>
      <h2 class="m-0">{{ t('install.title') }}</h2>
      <p class="m-0 mt-2">{{ apiKey ? t('install.introKey') : t('install.intro') }}</p>
    </header>

    <GTTabs :tabs="Object.keys(snippets).map((id) => ({ id, label: t(`install.${id}`) }))">
      <GTTabPanel v-for="(code, id) in snippets" :id="id" :key="id">
        <CodeBlock :code="code" :language="LANGUAGES[id] ?? 'txt'" :label="FILENAMES[id]" />
      </GTTabPanel>
    </GTTabs>
  </section>
</template>
