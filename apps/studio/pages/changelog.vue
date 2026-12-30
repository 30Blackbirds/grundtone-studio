<script setup lang="ts">
  definePageMeta({ layout: 'auth' })
  const { t } = useI18n()

  const load = (source: 'studio' | 'sdk') =>
    useAsyncData(`changelog-${source}`, () => $fetch<{ html: string }>(`/api/changelog/${source}`))
  const [{ data: studio }, { data: sdk }] = await Promise.all([load('studio'), load('sdk')])
</script>

<template>
  <TextPage :title="t('changelog.title')" :lead="t('changelog.intro')">
    <GTTabs
      :tabs="[
        { id: 'studio', label: t('changelog.studio') },
        { id: 'sdk', label: t('changelog.sdk') },
      ]"
    >
      <!-- The text is English only, whatever language Studio is in. -->
      <GTTabPanel id="studio">
        <div v-if="studio?.html" class="text-page__body" lang="en" v-html="studio.html" />
        <p v-else>{{ t('changelog.empty') }}</p>
      </GTTabPanel>
      <GTTabPanel id="sdk">
        <div v-if="sdk?.html" class="text-page__body" lang="en" v-html="sdk.html" />
        <p v-else>{{ t('changelog.empty') }}</p>
      </GTTabPanel>
    </GTTabs>
  </TextPage>
</template>
