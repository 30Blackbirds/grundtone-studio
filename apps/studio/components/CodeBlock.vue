<script setup lang="ts">
  // GTCodeBlock with its texts in the language of the app.
  defineProps<{ code: string; language: string; label?: string }>()
  const { t } = useI18n()
</script>

<template>
  <GTCodeBlock
    :code="code"
    :language="language"
    :label="label"
    :copy-label="label ? `${t('apiKeys.copyCode')}, ${label}` : t('apiKeys.copyCode')"
    :copied-label="t('apiKeys.copied')"
    :copy-text="t('apiKeys.copy')"
    :copied-text="t('apiKeys.copied')"
    :failed-text="t('apiKeys.copyFailed')"
  />
</template>
