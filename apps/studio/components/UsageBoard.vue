<script setup lang="ts">
  import type { TeamUsage } from '~~/composables/useTeamUsage'
  import type { BrandSummary } from '~~/server/lib/brands'
  import type { UsageApp } from '~~/server/lib/usage'
  import { fieldStyle } from '~~/utils/tones'
  import { addUp, changePerDay, dataSize, shortDay } from '~~/utils/usage-view'

  // The numbers of a team, a client or a brand, for the chosen period.
  const props = defineProps<{
    usage: TeamUsage
    brands: BrandSummary[]
    slug: string
    orgId: string
    isOwner: boolean
  }>()
  defineEmits<{ cleared: [] }>()

  const { t, locale } = useI18n()
  const number = (n: number) => n.toLocaleString(locale.value)
  const sums = computed(() => addUp(props.usage.days))
  const change = computed(() => changePerDay(props.usage.days, props.usage.before))
  // Rounded down: 100 % would say that no call reached Studio.
  const answered = computed(() =>
    sums.value.files ? Math.floor((props.usage.answeredByCdn / sums.value.files) * 100) : null,
  )
  const quiet = computed(() => !sums.value.files && !sums.value.api)

  const figures = computed(() => [
    { key: 'data', value: dataSize(sums.value.bytes, locale.value) },
    { key: 'api', value: number(sums.value.api) },
    { key: 'refused', value: number(sums.value.refused) },
  ])
  const chart = (key: 'files' | 'api') =>
    props.usage.days.map((d) => ({ day: d.day, value: d[key] }))
  const mostBytes = computed(() => Math.max(1, ...props.usage.files.map((f) => f.bytes)))
  const dayRows = computed(() =>
    [...props.usage.days].reverse().map((d) => ({
      day: shortDay(d.day, locale.value),
      files: number(d.files),
      api: number(d.api),
      refused: number(d.refused),
      data: dataSize(d.bytes, locale.value),
    })),
  )

  const brandById = computed(() => new Map(props.brands.map((b) => [b.id, b])))
  const nameOf = (app: UsageApp) => app.name ?? t('usage.unnamed')
  const keysPath = (brand: BrandSummary) => `/orgs/${props.slug}/projects/${brand.slug}/keys`
  const now = new Date()
  const appRows = computed(() =>
    props.usage.apps.map((app) => ({
      id: app.id,
      app: nameOf(app),
      note: app.stopped ? t('usage.stopped') : app.environment === 'test' ? t('usage.test') : '',
      brand: app.brandId ? brandById.value.get(app.brandId) : undefined,
      kind: app.appKind ? t(`appKinds.${app.appKind}.label`) : t(`audit.keyTypes.${app.keyType}`),
      calls: number(app.calls),
      busiest: t('usage.ofLimit', { n: number(app.busiest), limit: number(app.rateLimit) }),
      refused: number(app.refused),
      last: app.lastUsedAt
        ? relativeTime(new Date(app.lastUsedAt), now, locale.value)
        : t('usage.never'),
    })),
  )
  // A key that is stopped is refused for that, and has no limit to raise.
  const limited = computed(() => props.usage.apps.filter((a) => a.limitedOn && !a.stopped))

  const counting = computed(() => {
    const { cdn, cdnReadUntil } = props.usage.counting
    if (!cdn) return ''
    if (!cdnReadUntil) return t('usage.studioOnly')
    return t('usage.cdnUntil', { time: absoluteDate(new Date(cdnReadUntil), locale.value) })
  })
  const teamFacts = computed(() => {
    const team = props.usage.team
    if (!team) return []
    const home = `/orgs/${props.slug}`
    return [
      { key: 'clients', value: number(team.clients), to: home },
      {
        key: 'liveBrands',
        value:
          team.liveBrandLimit === null
            ? number(team.liveBrands)
            : t('usage.ofLimit', {
                n: number(team.liveBrands),
                limit: number(team.liveBrandLimit),
              }),
        to: home,
      },
      { key: 'keys', value: number(team.keys) },
      { key: 'people', value: number(team.people), to: `${home}/members` },
      { key: 'fontFiles', value: number(team.fontFiles) },
      { key: 'versions', value: number(team.versions) },
    ]
  })
</script>

<template>
  <div class="flex flex-col gap-10">
    <GTAlert v-if="limited.length" variant="warning" :heading="t('usage.limited')">
      <ul class="m-0 pl-4">
        <li v-for="app in limited" :key="app.id">
          {{
            t(app.brandId ? 'usage.limitedApp' : 'usage.limitedKey', {
              app: nameOf(app),
              brand: brandById.get(app.brandId ?? '')?.name ?? '',
              limit: number(app.rateLimit),
              day: shortDay(app.limitedOn!, locale),
            })
          }}
        </li>
      </ul>
      <p class="mb-0">{{ t('usage.limitedHelp') }}</p>
    </GTAlert>

    <GTEmptyState v-if="quiet" :title="t('usage.quiet')" :text="t('usage.quietBody')" />
    <template v-else>
      <dl class="usage-figures">
        <div class="usage-figures__lead">
          <dt>{{ t('usage.files') }}</dt>
          <dd class="usage-figures__value">{{ number(sums.files) }}</dd>
          <dd v-if="change !== null" class="text-secondary">
            {{
              t(change < 0 ? 'usage.less' : 'usage.more', {
                percent: number(Math.abs(change)),
                n: usage.days.length,
              })
            }}
          </dd>
        </div>
        <div v-for="f in figures" :key="f.key">
          <dt>{{ t(`usage.${f.key}`) }}</dt>
          <dd class="usage-figures__value">{{ f.value }}</dd>
        </div>
      </dl>

      <DayChart :title="t('usage.files')" :days="chart('files')" />
      <div class="usage-pair">
        <DayChart :title="t('usage.api')" :days="chart('api')" small />
        <section>
          <h2 class="mt-0">{{ t('usage.fetched') }}</h2>
          <ul class="list-reset usage-kinds">
            <!-- The length of a bar is DATA, so it is bound. -->
            <li v-for="f in usage.files" :key="f.kind" :style="{ '--share': f.bytes / mostBytes }">
              <span>{{ t(`usage.kinds.${f.kind}`) }}</span>
              <span
                ><strong>{{ dataSize(f.bytes, locale) }}</strong
                >, {{ t('usage.calls', { n: number(f.calls) }, f.calls) }}</span
              >
            </li>
          </ul>
        </section>
      </div>

      <GTDetails :summary="t('usage.table')">
        <GTTable
          :caption="t('usage.table')"
          :columns="[
            { key: 'day', label: t('usage.day') },
            { key: 'files', label: t('usage.files'), numeric: true },
            { key: 'api', label: t('usage.api'), numeric: true },
            { key: 'refused', label: t('usage.refused'), numeric: true },
            { key: 'data', label: t('usage.data'), numeric: true },
          ]"
          :rows="dayRows"
          density="compact"
          responsive
        />
      </GTDetails>
    </template>

    <section v-if="appRows.length">
      <h2 class="mt-0">{{ t('usage.apps') }}</h2>
      <GTTable
        :caption="t('usage.apps')"
        :columns="[
          { key: 'app', label: t('usage.app') },
          { key: 'brand', label: t('usage.brand') },
          { key: 'kind', label: t('usage.kind') },
          { key: 'calls', label: t('usage.callsHead'), numeric: true },
          { key: 'busiest', label: t('usage.busiest'), numeric: true },
          { key: 'refused', label: t('usage.refused'), numeric: true },
          { key: 'last', label: t('usage.last') },
        ]"
        :rows="appRows"
        responsive
        stack-below="lg"
      >
        <template #cell-app="{ row }">
          <span class="usage-text"
            >{{ row.app
            }}<span v-if="row.note" class="text-secondary"> ({{ row.note }})</span></span
          >
        </template>
        <template #cell-brand="{ value }">
          <NuxtLink v-if="value" :to="keysPath(value as BrandSummary)" class="usage-brand">
            <span class="usage-brand__color" :style="fieldStyle((value as BrandSummary).color)" />{{
              (value as BrandSummary).name
            }}
          </NuxtLink>
          <template v-else>–</template>
        </template>
      </GTTable>
    </section>

    <div v-if="teamFacts.length" class="usage-pair">
      <section>
        <h2 class="mt-0">{{ t('usage.team.title') }}</h2>
        <dl class="usage-facts">
          <div v-for="fact in teamFacts" :key="fact.key">
            <dt>
              <NuxtLink v-if="fact.to" :to="fact.to">{{ t(`usage.team.${fact.key}`) }}</NuxtLink>
              <template v-else>{{ t(`usage.team.${fact.key}`) }}</template>
            </dt>
            <dd>{{ fact.value }}</dd>
          </div>
        </dl>
      </section>
      <UsageCdn
        :org-id="orgId"
        :counting="usage.counting"
        :answered="answered"
        :cleared-at="usage.cdnClearedAt"
        :can-clear="isOwner"
        @cleared="$emit('cleared')"
      />
    </div>

    <div class="text-secondary text-sm">
      <p v-if="counting" class="mt-0">{{ counting }}</p>
      <p class="m-0">{{ t('usage.about') }}</p>
    </div>
  </div>
</template>
