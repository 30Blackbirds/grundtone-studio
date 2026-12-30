<script setup lang="ts">
  // The frame of every page that is read: terms, privacy, guides.
  const props = defineProps<{ title: string; lead?: string }>()

  const { t } = useI18n()
  useHead({ title: () => `${props.title} · ${t('app.name')}` })
</script>

<template>
  <article class="text-page">
    <h1 class="text-page__title">{{ title }}</h1>
    <p v-if="lead" class="text-page__lead">{{ lead }}</p>
    <slot />
  </article>
</template>
