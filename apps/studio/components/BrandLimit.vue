<script setup lang="ts">
  // The team may have no more brands, or no more live ones. A limit, not an error.
  const props = defineProps<{ kind: 'brands' | 'live'; limit: number; team: string }>()
  const { t } = useI18n()
  // Set by a layer that sells higher limits (app.config.ts); unset on self-host.
  const upgradePath = useAppConfig().studio.upgradePath
  const heading = computed(() => t(`limit.${props.kind}`, { count: props.limit }, props.limit))
</script>

<template>
  <GTAlert variant="info" :heading="heading">
    <p v-if="kind === 'live'" class="m-0 mb-2">{{ t('limit.kept') }}</p>
    <NuxtLink v-if="upgradePath" :to="`${upgradePath}?org=${team}`">{{
      t('limit.plans')
    }}</NuxtLink>
    <p v-else class="m-0">{{ t('limit.ask') }}</p>
  </GTAlert>
</template>
