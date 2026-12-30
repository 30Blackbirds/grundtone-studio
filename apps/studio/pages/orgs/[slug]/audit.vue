<script setup lang="ts">
  import { organization } from '~~/lib/auth-client'
  import { REDACTED_EMAIL } from '~~/lib/deleted-person'
  import { keyLabel } from '~~/utils/app-key'
  import { AUDIT_ACTIONS } from '~~/utils/audit-actions'
  import {
    actorLabel,
    auditObject,
    dayLabel,
    fullTimestamp,
    machineActor,
    periodStart,
    timeOfDay,
    type PeriodFilter,
  } from '~~/utils/audit-view'

  definePageMeta({ layout: 'app' })

  const { t, te, locale } = useI18n()
  const { activeOrg, canManageOrgMembers } = useOrgContext()

  interface AuditRow {
    id: string
    organizationId: string
    actorUserId: string | null
    actorEmail: string | null
    action: string
    targetType: string | null
    targetId: string | null
    targetLabel: string | null
    before: Record<string, unknown> | null
    after: Record<string, unknown> | null
    ipAddress: string | null
    userAgent: string | null
    createdAt: string
    actorKey: { name: string | null; keyPrefix: string; keyType: string } | null
  }

  interface AuditPage {
    items: AuditRow[]
    nextBefore: string | null
    nextBeforeId: string | null
  }

  const PERIODS: PeriodFilter[] = ['all', '7d', '30d', '90d']

  // Default "all": on a compliance surface a default period would quietly hide
  // older events ([designer] 2026-09-17). "Load older" handles volume.
  const actionFilter = ref('all')
  const actorFilter = ref('all')
  const periodFilter = ref<PeriodFilter>('all')
  const search = ref('')
  const debouncedSearch = ref('')
  let searchTimer: ReturnType<typeof setTimeout> | undefined
  watch(search, (value) => {
    clearTimeout(searchTimer)
    searchTimer = setTimeout(() => (debouncedSearch.value = value.trim()), 300)
  })
  onUnmounted(() => clearTimeout(searchTimer))

  // Members for the actor filter and for showing names instead of emails.
  const { data: members } = await useAsyncData(
    () => `audit-members-${activeOrg.value?.id ?? 'none'}`,
    async () => {
      if (!activeOrg.value?.id) return []
      const res = await organization.listMembers({
        query: { organizationId: activeOrg.value.id },
        fetchOptions: { headers: useRequestHeaders(['cookie']) as HeadersInit },
      })
      return res.data?.members ?? []
    },
    { default: () => [], watch: [activeOrg] },
  )
  const nameByUserId = computed(
    () => new Map(members.value.map((m) => [m.userId, m.user?.name || null])),
  )
  const actorOptions = computed(() => [
    { value: 'all', label: t('audit.allActors') },
    ...members.value.map((m) => ({ value: m.userId, label: m.user?.name || m.user?.email || '' })),
  ])

  // Cursor pagination, accumulated by "load older"; any filter change resets it.
  // Search runs server-side over the whole history (UX-audit finding 13).
  const rows = ref<AuditRow[]>([])
  const cursor = ref<{ before: string; beforeId: string } | null>(null)
  const hasMore = ref(false)
  const loading = ref(false)

  // Action labels are translated here, so the actions whose label matches the
  // search are sent along and matched by key on the server.
  function actionsMatchingLabel(q: string): string[] {
    const needle = q.toLowerCase()
    return AUDIT_ACTIONS.filter((a) => t(auditActionKey(a)).toLowerCase().includes(needle))
  }

  // The same filters go to the list and to the export.
  function filterParams(): URLSearchParams {
    const qs = new URLSearchParams()
    if (actionFilter.value !== 'all') qs.set('action', actionFilter.value)
    if (actorFilter.value !== 'all') qs.set('actor', actorFilter.value)
    const after = periodStart(periodFilter.value, new Date())
    if (after) qs.set('after', after.toISOString())
    if (debouncedSearch.value) {
      qs.set('q', debouncedSearch.value)
      const labelMatches = actionsMatchingLabel(debouncedSearch.value)
      if (labelMatches.length) qs.set('qActions', labelMatches.join(','))
    }
    return qs
  }

  async function loadPage(reset: boolean) {
    if (!activeOrg.value?.id || !canManageOrgMembers.value) return
    loading.value = true
    try {
      const qs = filterParams()
      if (!reset && cursor.value) {
        qs.set('before', cursor.value.before)
        qs.set('beforeId', cursor.value.beforeId)
      }
      const fetcher = $fetch as (url: string, opts?: unknown) => Promise<AuditPage>
      const page = await fetcher(
        `/api/orgs/${activeOrg.value.id}/audit${qs.toString() ? '?' + qs.toString() : ''}`,
        { headers: useRequestHeaders(['cookie']) },
      )
      rows.value = reset ? page.items : [...rows.value, ...page.items]
      hasMore.value = page.nextBefore !== null
      cursor.value =
        page.nextBefore && page.nextBeforeId
          ? { before: page.nextBefore, beforeId: page.nextBeforeId }
          : null
    } finally {
      loading.value = false
    }
  }

  watch(
    [activeOrg, actionFilter, actorFilter, periodFilter, debouncedSearch, canManageOrgMembers],
    () => loadPage(true),
    { immediate: true },
  )

  const actionOptions = computed(() => [
    { value: 'all', label: t(auditActionKey('all')) },
    ...AUDIT_ACTIONS.map((a) => ({ value: a as string, label: t(auditActionKey(a)) })).sort(
      (a, b) => a.label.localeCompare(b.label, locale.value),
    ),
  ])
  const filtered = computed(
    () =>
      actionFilter.value !== 'all' ||
      actorFilter.value !== 'all' ||
      periodFilter.value !== 'all' ||
      debouncedSearch.value !== '',
  )
  function clearFilters() {
    actionFilter.value = actorFilter.value = periodFilter.value = 'all'
    search.value = debouncedSearch.value = ''
  }

  const now = new Date()
  const tableRows = computed(() =>
    rows.value.map((row) => ({
      id: row.id,
      day: dayLabel(row.createdAt, now, locale.value),
      time: timeOfDay(row.createdAt, locale.value),
      createdAt: row.createdAt,
      exact: fullTimestamp(row.createdAt, locale.value),
      who: actorOf(row),
      what: t(auditActionKey(row.action)),
      where: auditObject(row),
      ip: row.ipAddress,
    })),
  )
  const viewerTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone

  function actorOf(row: AuditRow): string {
    // A key is an actor too (AC-G1): name it rather than calling it "System".
    const key = machineActor(row)
    if (key?.known) {
      const typeKey = `audit.keyTypes.${key.keyType}`
      const type = te(typeKey) ? t(typeKey) : key.keyType
      return t('audit.keyActor', { key: keyLabel(key), type })
    }
    if (key) return t('audit.deletedKeyActor')
    if (row.actorEmail === REDACTED_EMAIL) return t('audit.deletedPerson')
    const name = row.actorUserId ? nameByUserId.value.get(row.actorUserId) : null
    return actorLabel({ actorName: name, actorEmail: row.actorEmail }) ?? t('audit.systemActor')
  }

  // Server-side export of the WHOLE filtered history, not the loaded rows.
  // The server refuses (413) instead of truncating above its row cap, and
  // records the export in the audit log.
  // useToast is Nuxt's auto-import (@grundtone/vue/src/composables), the same
  // module instance GTToastContainer reads. An explicit import from
  // '@grundtone/vue' resolves to dist/ and its toasts never render.
  const toast = useToast()
  const exporting = ref(false)
  async function exportCsv() {
    if (!activeOrg.value?.id) return
    exporting.value = true
    try {
      const qs = filterParams()
      const res = await fetch(
        `/api/orgs/${activeOrg.value.id}/audit/export${qs.toString() ? '?' + qs.toString() : ''}`,
        { credentials: 'include' },
      )
      if (!res.ok) {
        toast.error(res.status === 413 ? t('audit.exportTooLarge') : t('audit.exportFailed'))
        return
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `audit-${activeOrg.value.slug}-${new Date().toISOString().slice(0, 10)}.csv`
      a.click()
      URL.revokeObjectURL(url)
    } finally {
      exporting.value = false
    }
  }
</script>

<template>
  <section class="p-6 flex flex-col gap-6">
    <GTPageHeader
      :title="t('audit.title')"
      :description="
        canManageOrgMembers ? t('audit.timezoneNote', { tz: viewerTimeZone }) : undefined
      "
    >
      <template v-if="canManageOrgMembers">
        <!-- Kept although filters reload by themselves: "has anything happened
             since I opened this page" is the question this screen answers. -->
        <GTButton variant="secondary" :loading="loading" @click="loadPage(true)">
          {{ t('audit.refresh') }}
        </GTButton>
        <GTButton v-if="rows.length" variant="secondary" :loading="exporting" @click="exportCsv">
          {{ t('audit.exportCsv') }}
        </GTButton>
      </template>
    </GTPageHeader>

    <GTAlert v-if="!canManageOrgMembers" variant="info" :heading="t('audit.restrictedHeading')">
      {{ t('audit.restrictedBody') }}
    </GTAlert>

    <template v-else>
      <div class="audit-filters">
        <GTInput
          v-model="search"
          type="search"
          :label="t('audit.search')"
          :help-text="t('audit.searchHelp')"
        />
        <GTSelect v-model="actorFilter" :label="t('audit.filterByActor')" :options="actorOptions" />
        <GTSelect
          v-model="actionFilter"
          :label="t('audit.filterByAction')"
          :options="actionOptions"
        />
        <GTSelect
          v-model="periodFilter"
          :label="t('audit.filterByPeriod')"
          :options="PERIODS.map((p) => ({ value: p, label: t(`audit.period.${p}`) }))"
        />
      </div>

      <template v-if="rows.length">
        <!-- Nothing that matters for an audit hides in a tooltip: what changed
             and the IP address are on every row. -->
        <GTTable
          :caption="t('audit.title')"
          :columns="[
            { key: 'when', label: t('audit.columns.time') },
            { key: 'who', label: t('audit.columns.actor') },
            { key: 'what', label: t('audit.columns.action') },
            { key: 'where', label: t('audit.columns.object') },
            { key: 'ip', label: t('audit.columns.ip') },
          ]"
          :rows="tableRows"
          responsive
          stack-below="lg"
        >
          <template #cell-when="{ row }">
            <time :datetime="String(row.createdAt)" :title="String(row.exact)"
              >{{ row.day }}, {{ row.time }}</time
            >
          </template>
          <template #cell-who="{ value }"
            ><span class="audit-text">{{ value }}</span></template
          >
          <template #cell-where="{ value }"
            ><span class="audit-text">{{ value }}</span></template
          >
          <template #cell-ip="{ value }"
            ><span class="audit-text">{{ value || '–' }}</span></template
          >
        </GTTable>
        <div v-if="hasMore">
          <GTButton variant="secondary" :loading="loading" @click="loadPage(false)">
            {{ t('audit.loadOlder') }}
          </GTButton>
        </div>
      </template>
      <GTEmptyState
        v-else-if="!loading && filtered"
        :title="t('audit.noMatches')"
        :text="t('audit.noMatchesBody')"
        live
      >
        <GTButton variant="secondary" @click="clearFilters">{{ t('audit.clear') }}</GTButton>
      </GTEmptyState>
      <GTEmptyState v-else-if="!loading" :title="t('audit.empty')" :text="t('audit.emptyBody')" />

      <p class="m-0 text-secondary">{{ t('audit.retention') }}</p>
    </template>
  </section>
</template>

<style scoped>
  .audit-filters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr));
    gap: 1rem;
    align-items: start;
  }

  /* An address or a key has no place to break. */
  .audit-text {
    overflow-wrap: anywhere;
  }
</style>
