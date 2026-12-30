<script setup lang="ts">
  import { appSnippets, type AppSnippetId } from '~~/utils/install-snippets'

  const props = defineProps<{
    /** A key in full, or null: then the code says where the key goes. */
    apiKey: string | null
    /** Where to publish, when nothing is live and the code would give nothing yet. */
    publishPath?: string
  }>()
  const { t } = useI18n()

  // One source with the guide (KH-1178).
  const cdnBase = useCdnBase()

  const snippets = computed(() =>
    appSnippets({ cdnBase: cdnBase.value, sampleKey: props.apiKey ?? t('install.keyPlace') }),
  )

  // Only where the code has one file it belongs in; curl goes in a terminal.
  const TABS: { id: AppSnippetId; language: string; file?: string }[] = [
    { id: 'html', language: 'html', file: 'index.html' },
    { id: 'nuxt', language: 'vue', file: 'app.vue' },
    { id: 'next', language: 'tsx', file: 'app/layout.tsx' },
    { id: 'curl', language: 'sh' },
  ]
</script>

<template>
  <section class="flex flex-col gap-4">
    <header>
      <h2 class="m-0">{{ t('install.title') }}</h2>
      <p class="m-0 mt-2">
        {{ apiKey ? t('install.introKey') : t('install.intro', { place: t('install.keyPlace') }) }}
      </p>
    </header>
    <GTAlert v-if="publishPath" variant="info">
      {{ t('install.notPublished') }}
      <NuxtLink :to="publishPath">{{ t('publish.open') }}</NuxtLink>
    </GTAlert>

    <GTTabs :tabs="TABS.map(({ id }) => ({ id, label: t(`install.${id}`) }))">
      <GTTabPanel v-for="tab in TABS" :id="tab.id" :key="tab.id">
        <CodeBlock :code="snippets[tab.id]" :language="tab.language" :label="tab.file" />
      </GTTabPanel>
    </GTTabs>
  </section>
</template>
