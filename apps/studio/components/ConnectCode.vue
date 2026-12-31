<script setup lang="ts">
  import type { AppKind } from '~~/utils/app-kinds'
  import { connectSteps } from '~~/utils/install-snippets'

  // What to put where, for one kind of app.
  const props = defineProps<{
    kind: AppKind
    /** A key in full, or null: then the code says where the key goes. */
    apiKey: string | null
  }>()
  const { t } = useI18n()

  // One source with the guide (KH-1178).
  const cdnBase = useCdnBase()

  const steps = computed(() =>
    connectSteps(props.kind, {
      cdnBase: cdnBase.value,
      sampleKey: props.apiKey ?? t('install.keyPlace'),
    }),
  )
</script>

<template>
  <div class="flex flex-col gap-4">
    <div v-for="step in steps" :key="step.id" class="flex flex-col gap-2">
      <p class="m-0">{{ t(`install.steps.${step.id}`) }}</p>
      <CodeBlock :code="step.code" :language="step.language" :label="step.file" />
    </div>
  </div>
</template>
