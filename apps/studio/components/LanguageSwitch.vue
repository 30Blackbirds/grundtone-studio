<script setup lang="ts">
  import type { OverflowMenuItem } from '@grundtone/vue'

  const { locale, locales, setLocale } = useI18n()

  const typedLocales = computed(() => locales.value as { code: string; name: string }[])
  const current = computed(() => typedLocales.value.find((l) => l.code === locale.value))

  const items = computed<OverflowMenuItem[]>(() =>
    typedLocales.value.map((l) => ({
      label: l.name,
      value: l.code,
      active: l.code === locale.value,
    })),
  )

  async function onSelect(item: OverflowMenuItem) {
    if (item.value && item.value !== locale.value) {
      await setLocale(item.value as 'da' | 'en')
    }
  }
</script>

<template>
  <GTOverflowMenu
    :items="items"
    :label="current?.name ?? locale"
    :aria-label="$t('app.language')"
    align="right"
    @select="onSelect"
  />
</template>
