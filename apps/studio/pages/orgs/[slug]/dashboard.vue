<script setup lang="ts">
  import { NO_CLIENT } from '~~/utils/client-choice'
  import { saveFile } from '~~/utils/save-file'
  import { usageCsv } from '~~/utils/usage-view'

  definePageMeta({ layout: 'app' })

  const { t } = useI18n()
  const route = useRoute()
  const { activeOrg, isOwner } = useOrgContext()
  const slug = computed(() => route.params.slug as string)
  const { days, client, brand, choose, data, error, status, refresh, noAccess } = useTeamUsage(slug)

  const brands = computed(() => data.value?.list.brands ?? [])
  // Only clients with a brand this person can see: another one has no numbers to show.
  const clientOptions = computed(() => {
    const used = new Set(brands.value.map((b) => b.clientId))
    const named = (data.value?.list.clients ?? []).filter((c) => used.has(c.id))
    if (!named.length) return []
    return [
      { value: ALL, label: t('clients.all') },
      ...named.map((c) => ({ value: c.id, label: c.name })),
      ...(used.has(null) ? [{ value: NO_CLIENT, label: t('clients.none') }] : []),
    ]
  })
  const brandOptions = computed(() => [
    { value: ALL, label: t('usage.allBrands') },
    ...brands.value
      .filter((b) => client.value === ALL || (b.clientId ?? NO_CLIENT) === client.value)
      .map((b) => ({ value: b.id, label: b.name })),
  ])
  const periodOptions = computed(() =>
    PERIODS.map((value) => ({ value, label: t('usage.lastDays', { n: value }) })),
  )

  function download() {
    if (!data.value) return
    const { usage, of } = data.value
    const about =
      brands.value.find((b) => b.id === of.brand)?.slug ??
      clientOptions.value.find((c) => c.value === of.client && c.value !== ALL)?.label ??
      slug.value
    const name = `${about}-${usage.days[0]!.day}-${usage.days.at(-1)!.day}.csv`
    saveFile(new Blob([usageCsv(usage.days)], { type: 'text/csv' }), name)
  }
</script>

<template>
  <section class="p-6 flex flex-col gap-6">
    <GTPageHeader :title="t('nav.dashboard')">
      <GTButton v-if="brands.length" variant="secondary" @click="download">
        {{ t('usage.download') }}
      </GTButton>
    </GTPageHeader>

    <GTAlert v-if="noAccess" variant="info" :heading="t('usage.noAccess')">
      {{ t('usage.noAccessBody') }}
    </GTAlert>
    <GTAlert v-else-if="error" variant="error" :heading="t('usage.loadFailed')">
      <GTButton size="sm" variant="secondary" @click="refresh()">{{ t('brands.retry') }}</GTButton>
      <GTButton
        v-if="client !== ALL || brand !== ALL"
        size="sm"
        variant="secondary"
        @click="choose({ client: ALL, brand: ALL })"
      >
        {{ t('usage.showAll') }}
      </GTButton>
    </GTAlert>
    <div v-else-if="!data" class="flex justify-center p-6">
      <GTSpinner :label="t('app.loading')" />
    </div>
    <GTEmptyState v-else-if="!brands.length" :title="t('usage.quiet')" :text="t('usage.noBrands')">
      <GTButton @click="navigateTo(`/orgs/${slug}`)">{{ t('usage.toBrands') }}</GTButton>
    </GTEmptyState>
    <template v-else>
      <div class="usage-filters">
        <GTSelect
          :model-value="days"
          :label="t('usage.period')"
          :options="periodOptions"
          block
          @update:model-value="choose({ days: $event })"
        />
        <GTSelect
          v-if="clientOptions.length"
          :model-value="client"
          :label="t('usage.client')"
          :options="clientOptions"
          block
          @update:model-value="choose({ client: $event, brand: ALL })"
        />
        <GTSelect
          :model-value="brand"
          :label="t('usage.brand')"
          :options="brandOptions"
          block
          @update:model-value="choose({ brand: $event })"
        />
      </div>
      <UsageBoard
        :usage="data.usage"
        :brands="brands"
        :slug="slug"
        :org-id="activeOrg!.id"
        :is-owner="isOwner"
        :aria-busy="status === 'pending'"
        @cleared="refresh()"
      />
    </template>
  </section>
</template>
