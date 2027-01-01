<script setup lang="ts">
  import { installSnippets, NEEDS_PACKAGE, type InstallSnippetId } from '~~/utils/install-snippets'

  definePageMeta({ layout: 'auth' })
  const { t } = useI18n()

  // One source with the in-app snippet (KH-1178). The production host is NOT
  // spelled out here any more: prod refuses to boot without an explicit
  // cdnBase, so the fallback inside is only ever a dev/self-host value.
  const cdnBase = useCdnBase()
  const sampleKey = 'pk_live_<your-key>'

  // The snippets live in utils/install-snippets.ts so the recommendation (SSR
  // frameworks link tokens.css in the server-rendered head) is unit-tested.
  const snippets = computed(() => installSnippets({ cdnBase: cdnBase.value, sampleKey }))

  const tabs: Array<{ id: InstallSnippetId; label: string; language: string }> = [
    { id: 'scriptTag', label: t('integrationGuide.scriptTag'), language: 'html' },
    { id: 'vue', label: 'Vue 3', language: 'ts' },
    { id: 'nuxt', label: 'Nuxt', language: 'vue' },
    { id: 'next', label: 'Next.js', language: 'tsx' },
    { id: 'react', label: 'React (SPA)', language: 'tsx' },
    { id: 'svelte', label: 'Svelte', language: 'ts' },
    { id: 'angular', label: 'Angular', language: 'ts' },
  ]
</script>

<template>
  <TextPage :title="t('integrationGuide.title')" :lead="t('integrationGuide.intro')">
    <div class="flex flex-col gap-4 mb-6">
      <GTAlert variant="info" :heading="t('integrationGuide.keyNoticeHeading')">
        {{ t('integrationGuide.keyNoticeBody') }}
        <NuxtLink to="/dashboard">{{ t('integrationGuide.keyNoticeLink') }}</NuxtLink>
      </GTAlert>

      <GTAlert variant="info" :heading="t('integrationGuide.ssrHeading')">
        {{ t('integrationGuide.ssrBody') }}
      </GTAlert>
    </div>

    <GTTabs :tabs="tabs.map((tab) => ({ id: tab.id, label: tab.label }))">
      <GTTabPanel v-for="tab in tabs" :id="tab.id" :key="tab.id">
        <GTAlert
          v-if="NEEDS_PACKAGE.includes(tab.id)"
          variant="warning"
          :heading="t('integrationGuide.packageHeading')"
          class="mb-4"
        >
          {{ t('integrationGuide.packageBody') }}
        </GTAlert>
        <CodeBlock :code="snippets[tab.id]" :language="tab.language" />
      </GTTabPanel>
    </GTTabs>

    <section>
      <h2>{{ t('integrationGuide.sriHeading') }}</h2>
      <p>{{ t('integrationGuide.sriBody') }}</p>
      <CodeBlock :code="snippets.sri" language="html" />
    </section>

    <section>
      <h2>{{ t('integrationGuide.modeHeading') }}</h2>
      <p>{{ t('integrationGuide.modeBody') }} {{ t('integrationGuide.packageBody') }}</p>
      <CodeBlock :code="snippets.mode" language="ts" />
    </section>
  </TextPage>
</template>
