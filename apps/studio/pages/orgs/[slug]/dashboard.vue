<script setup lang="ts">
  import type { BrandsPayload } from '~~/server/lib/brands'
  import type { CountingSource } from '~~/server/lib/cdn-counts'
  import type { TeamUse } from '~~/server/lib/team-use'
  import type { Usage } from '~~/server/lib/usage'
  import { NO_CLIENT } from '~~/utils/client-choice'
  import { saveFile } from '~~/utils/save-file'
  import { usageCsv } from '~~/utils/usage-view'

  definePageMeta({ layout: 'app' })

  const { t } = useI18n()
  const { activeOrg } = useOrgContext()
  const route = useRoute()
  const router = useRouter()
  const slug = computed(() => route.params.slug as string)

  const PERIODS = ['7', '30', '90']
  // In the address, so a view can be shared and survives a reload.
  const days = computed(() =>
    PERIODS.includes(route.query.days as string) ? (route.query.days as string) : '30',
  )
  const client = computed(() => (route.query.client as string) || 'all')
  const brand = computed(() => (route.query.brand as string) || 'all')
  const choose = (change: Record<string, string>) =>
    router.replace({
      query: Object.fromEntries(
        Object.entries({ ...route.query, ...change }).filter(([, value]) => value !== 'all'),
      ),
    })

  const { data, error, status, refresh } = await useAsyncData(
    () => `usage-${slug.value}`,
    async () => {
      const org = activeOrg.value
      if (!org) return null
      const [list, usage] = await Promise.all([
        $fetch<BrandsPayload>('/api/brands', { query: { organizationSlug: org.slug } }),
        $fetch<Usage & { counting: CountingSource; team: TeamUse | null }>(
          `/api/orgs/${org.id}/usage`,
          {
            query: {
              days: days.value,
              client: client.value === 'all' ? undefined : client.value,
              brand: brand.value === 'all' ? undefined : brand.value,
            },
          },
        ),
      ])
      return { list, usage }
    },
    { default: () => null, watch: [() => activeOrg.value?.id, days, client, brand] },
  )

  const brands = computed(() => data.value?.list.brands ?? [])
  // Only clients with a brand this person can see: another one has no numbers to show.
  const clientOptions = computed(() => {
    const used = new Set(brands.value.map((b) => b.clientId))
    const named = (data.value?.list.clients ?? []).filter((c) => used.has(c.id))
    if (!named.length) return []
    return [
      { value: 'all', label: t('clients.all') },
      ...named.map((c) => ({ value: c.id, label: c.name })),
      ...(used.has(null) ? [{ value: NO_CLIENT, label: t('clients.none') }] : []),
    ]
  })
  const brandOptions = computed(() => [
    { value: 'all', label: t('usage.allBrands') },
    ...brands.value
      .filter((b) => client.value === 'all' || (b.clientId ?? NO_CLIENT) === client.value)
      .map((b) => ({ value: b.id, label: b.name })),
  ])
  const periodOptions = computed(() =>
    PERIODS.map((value) => ({ value, label: t('usage.lastDays', { n: value }) })),
  )

  function download() {
    const usage = data.value?.usage
    if (!usage) return
    const of =
      brands.value.find((b) => b.id === brand.value)?.slug ??
      clientOptions.value.find((c) => c.value === client.value && c.value !== 'all')?.label ??
      slug.value
    const name = `${of}-${usage.days[0]!.day}-${usage.days.at(-1)!.day}.csv`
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

    <GTAlert v-if="error" variant="error" :heading="t('usage.loadFailed')">
      <GTButton size="sm" variant="secondary" @click="refresh()">{{ t('brands.retry') }}</GTButton>
      <GTButton
        v-if="client !== 'all' || brand !== 'all'"
        size="sm"
        variant="secondary"
        @click="choose({ client: 'all', brand: 'all' })"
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
          @update:model-value="choose({ client: $event, brand: 'all' })"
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
        :aria-busy="status === 'pending'"
      />
    </template>
  </section>
</template>
