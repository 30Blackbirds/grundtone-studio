<script setup lang="ts">
  // The frame of every screen before sign-in: one title and what belongs to it.
  const props = defineProps<{ title: string }>()

  const { t } = useI18n()
  useHead({ title: () => `${props.title} · ${t('app.name')}` })
</script>

<template>
  <div class="auth-card">
    <h1 class="auth-card__title">{{ title }}</h1>
    <slot />
  </div>
</template>
