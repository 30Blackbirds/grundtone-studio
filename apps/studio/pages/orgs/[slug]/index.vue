<script setup lang="ts">
  import type { BrandSummary, BrandsPayload } from '~~/server/lib/brands'
  import { NO_CLIENT } from '~~/utils/client-choice'
  import { fieldStyle } from '~~/utils/tones'

  definePageMeta({ layout: 'app' })

  const { t, locale } = useI18n()
  const { activeOrg } = useOrgContext()
  const route = useRoute()
  const router = useRouter()
  const slug = computed(() => route.params.slug as string)

  // No default: a list that never came must not look like a team without brands.
  const {
    data,
    error: loadError,
    refresh,
  } = await useAsyncData<BrandsPayload | null>(
    () => `brands-${slug.value}`,
    () =>
      $fetch<BrandsPayload>('/api/brands', {
        headers: useRequestHeaders(['cookie']),
        query: { organizationSlug: slug.value },
      }),
    { default: () => null },
  )
  const brands = computed(() => data.value?.brands ?? [])

  // A team without clients sees one list and nothing about clients.
  const allGroups = computed(() => {
    const clients = data.value?.clients ?? []
    const under = (id: string | null) => brands.value.filter((b) => b.clientId === id)
    if (!clients.length) {
      return brands.value.length ? [{ id: '', name: '', client: null, brands: brands.value }] : []
    }
    return [
      ...clients.map((c) => ({ ...c, client: c, brands: under(c.id) })),
      { id: NO_CLIENT, name: t('clients.none'), client: null, brands: under(null) },
      // An empty client is only of use to somebody who can do something about it.
    ].filter((g) => g.brands.length || (g.client && data.value?.canRenameClients))
  })
  const hasClients = computed(() => allGroups.value.some((g) => g.client))
  const canFilter = computed(() => allGroups.value.filter((g) => g.client).length > 1)
  // In the address, so the list of one client can be shared and survives a reload.
  const only = computed(
    () => (canFilter.value && allGroups.value.find((g) => g.id === route.query.client)?.id) || '',
  )
  const groups = computed(() => allGroups.value.filter((g) => !only.value || g.id === only.value))
  const filterOptions = computed(() => [
    { value: 'all', label: t('clients.all') },
    ...allGroups.value.map((g) => ({ value: g.id, label: g.name })),
  ])
  const filterBy = (value: string) =>
    router.replace({ query: { ...route.query, client: value === 'all' ? undefined : value } })

  const newBrandPath = computed(
    () =>
      `/orgs/${slug.value}/new-brand${only.value && only.value !== NO_CLIENT ? `?client=${only.value}` : ''}`,
  )
  const brandPath = (brandSlug: string) => `/orgs/${slug.value}/projects/${brandSlug}/theme`
  const action = (b: BrandSummary) =>
    t(`brands.${b.canEdit ? (b.hasDraft ? 'review' : 'edit') : 'view'}`)
  const warningText = (n: number) => t('brands.warnings', { n }, n)

  const canEditAny = computed(() => brands.value.some((b) => b.canEdit))
  const waiting = computed(() =>
    brands.value
      .filter((b) => b.canEdit)
      .flatMap((b) => [
        ...(b.hasDraft
          ? [{ key: `${b.id}-draft`, b, text: t('brands.draft'), link: t('brands.review') }]
          : []),
        ...(b.warnings
          ? [{ key: `${b.id}-warn`, b, text: warningText(b.warnings), link: t('brands.look') }]
          : []),
      ]),
  )
  const now = new Date()

  // Kontrakt §2: eksplicit entitlements-refetch på checkout-success-URL'en, så
  // opgraderingen føles øjeblikkelig (ellers op til 60s TTL).
  const toast = useToast()
  onMounted(async () => {
    if (route.query.upgrade === 'success') {
      toast.success(t('toasts.upgraded'))
      await $fetch('/api/billing/entitlements-refresh', {
        method: 'POST',
        body: { organizationSlug: slug.value },
      }).catch(() => {})
      await router.replace({ query: { ...route.query, upgrade: undefined } })
    }
  })
</script>

<template>
  <section class="p-6">
    <header class="flex flex-wrap gap-3 justify-between items-center mb-6">
      <h1 class="m-0">{{ t('brands.title') }}</h1>
      <GTButton v-if="data?.canCreate && brands.length" @click="navigateTo(newBrandPath)">
        {{ t('newBrand.title') }}
      </GTButton>
    </header>

    <GTAlert v-if="loadError || !data" variant="error" :heading="t('brands.loadFailed')">
      <GTButton size="sm" variant="secondary" @click="refresh()">{{ t('brands.retry') }}</GTButton>
    </GTAlert>

    <template v-else>
      <div v-if="!brands.length" class="brand-first">
        <template v-if="data.canCreate">
          <h2 class="mt-0">{{ t('brands.firstTitle') }}</h2>
          <p>{{ t('brands.firstBody') }}</p>
          <ol class="mb-6">
            <li v-for="step in ['colours', 'try', 'publish']" :key="step">
              {{ t(`brands.steps.${step}`) }}
            </li>
          </ol>
          <GTButton @click="navigateTo(newBrandPath)">{{ t('brands.firstCta') }}</GTButton>
        </template>
        <p v-else class="m-0">{{ t('brands.firstViewer') }}</p>
      </div>

      <div v-if="canFilter" class="client-filter">
        <GTSelect
          :model-value="only || 'all'"
          :label="t('clients.show')"
          :options="filterOptions"
          block
          @update:model-value="filterBy"
        />
      </div>
      <section v-for="g in groups" :key="g.id" class="client-group">
        <header v-if="hasClients" class="client-group__head">
          <h2 class="m-0">{{ g.name }}</h2>
          <span class="text-tertiary text-sm">{{
            t('clients.count', { n: g.brands.length }, g.brands.length)
          }}</span>
          <ClientMenu
            v-if="g.client && data.canRenameClients && activeOrg"
            :client="g.client"
            :org-id="activeOrg.id"
            :can-delete="data.canDeleteClients && !g.brands.length"
            @changed="refresh()"
          />
        </header>
        <ul v-if="g.brands.length" class="brand-wall list-reset">
          <li v-for="b in g.brands" :key="b.id">
            <NuxtLink :to="brandPath(b.slug)" class="brand-card">
              <!-- The brand's own colour is DATA, so it is bound, not themed. -->
              <span class="brand-card__front" :style="fieldStyle(b.color)">
                <ToneBars class="brand-card__tones" :color="b.color" on-field />
                <component :is="hasClients ? 'h3' : 'h2'" class="brand-card__name">{{
                  b.name
                }}</component>
              </span>
              <span class="brand-card__foot">
                <strong>{{
                  b.live
                    ? t('project.active', { version: b.live.version })
                    : t('project.notPublished')
                }}</strong>
                <span v-if="b.hasDraft">{{ t('project.draftWaiting') }}</span>
                <span v-if="b.warnings">{{ warningText(b.warnings) }}</span>
                <span class="brand-card__action">{{ action(b) }}</span>
              </span>
            </NuxtLink>
          </li>
        </ul>
        <p v-else class="m-0">{{ t('clients.empty') }}</p>
      </section>

      <div v-if="brands.length && (canEditAny || data.activity.length)" class="brand-below">
        <section v-if="canEditAny">
          <h2>{{ t('brands.waiting') }}</h2>
          <ul v-if="waiting.length" class="brand-lines list-reset">
            <li v-for="w in waiting" :key="w.key">
              <span
                ><strong>{{ w.b.name }}</strong
                >: {{ w.text }}</span
              >
              <NuxtLink :to="brandPath(w.b.slug)">
                {{ w.link }}<span class="visually-hidden">, {{ w.b.name }}</span>
              </NuxtLink>
            </li>
          </ul>
          <p v-else>{{ t('brands.waitingNone') }}</p>
        </section>
        <section v-if="data.activity.length">
          <h2>{{ t('brands.latest') }}</h2>
          <ul class="brand-lines list-reset">
            <li v-for="a in data.activity" :key="a.id">
              <span>
                <template v-if="a.targetLabel">
                  <NuxtLink v-if="a.brandSlug" :to="brandPath(a.brandSlug)">{{
                    a.targetLabel
                  }}</NuxtLink>
                  <strong v-else>{{ a.targetLabel }}</strong>:
                </template>
                {{ t(auditActionKey(a.action)) }}
              </span>
              <span class="text-tertiary text-sm">
                <template v-if="a.actorEmail">{{ a.actorEmail }}, </template>
                <time
                  :datetime="a.createdAt"
                  :title="absoluteDate(new Date(a.createdAt), locale)"
                  >{{ relativeTime(new Date(a.createdAt), now, locale) }}</time
                >
              </span>
            </li>
          </ul>
          <NuxtLink :to="`/orgs/${slug}/audit`">{{ t('brands.latestAll') }}</NuxtLink>
        </section>
      </div>
    </template>
  </section>
</template>
