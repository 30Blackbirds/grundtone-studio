<script setup lang="ts">
  import { APP_KINDS, type AppKind } from '~~/utils/app-kinds'
  import { curlSnippet } from '~~/utils/install-snippets'

  const props = defineProps<{
    /** A key in full, or null: then the code says where the key goes. */
    apiKey: string | null
    /** The kind of the app the key is for. Without it every kind can be chosen. */
    kind?: AppKind
    /** The key gets the draft, not what is published. */
    draft?: boolean
    /** Where to publish, when nothing is live and the code would give nothing yet. */
    publishPath?: string
  }>()
  const { t } = useI18n()
  const cdnBase = useCdnBase()

  const curl = computed(() =>
    curlSnippet({ cdnBase: cdnBase.value, sampleKey: props.apiKey ?? t('install.keyPlace') }),
  )
</script>

<template>
  <section class="flex flex-col gap-4">
    <header>
      <h2 class="m-0">
        {{
          kind ? t('install.titleKind', { kind: t(`appKinds.${kind}.label`) }) : t('install.title')
        }}
      </h2>
      <p class="m-0 mt-2">
        {{
          apiKey
            ? t(draft ? 'install.introTestKey' : 'install.introKey')
            : t('install.intro', { place: t('install.keyPlace') })
        }}
      </p>
    </header>
    <GTAlert v-if="publishPath" variant="info">
      {{ t('install.notPublished') }}
      <NuxtLink :to="publishPath">{{ t('publish.open') }}</NuxtLink>
    </GTAlert>

    <ConnectCode v-if="kind" :kind="kind" :api-key="apiKey" />
    <GTTabs v-else :tabs="APP_KINDS.map((id) => ({ id, label: t(`appKinds.${id}.label`) }))">
      <GTTabPanel v-for="id in APP_KINDS" :id="id" :key="id">
        <ConnectCode :kind="id" :api-key="apiKey" />
      </GTTabPanel>
    </GTTabs>

    <GTDetails :summary="t('install.curl')" variant="subtle">
      <CodeBlock :code="curl" language="sh" />
    </GTDetails>
  </section>
</template>
