<script setup lang="ts">
  import { organization } from '~~/lib/auth-client'
  import { serverErrorText } from '~~/lib/server-errors'
  import { REDACTED_EMAIL } from '~~/lib/deleted-person'
  import { absoluteDate } from '~~/utils/relative-time'
  import { diffTokens } from '~~/utils/token-diff'
  import { fieldStyle } from '~~/utils/tones'

  const props = defineProps<{
    projectId: string
    canManage: boolean
    /** The address to publish from; only for a person who may. */
    publishPath?: string
  }>()
  const emit = defineEmits<{ activated: [] }>()
  const { t, locale } = useI18n()

  interface VersionRow {
    id: string
    version: number
    status: 'draft' | 'published'
    publishedAt: string | null
    publishedBy: string | null
    publishedByEmail: string | null
    publishedByKey: string | null
    note: string | null
    acceptedWarnings: unknown[] | null
    createdAt: string
    tokensJson: Record<string, unknown> & { colors?: { primary?: string } }
  }

  interface VersionsResponse {
    versions: VersionRow[]
    activeVersionId: string | null
  }

  const { data, refresh } = await useAsyncData<VersionsResponse>(
    () => `versions-${props.projectId}`,
    () =>
      $fetch<VersionsResponse>(`/api/projects/${props.projectId}/versions`, {
        headers: useRequestHeaders(['cookie']),
      }),
    { default: () => ({ versions: [], activeVersionId: null }) },
  )

  // Names instead of addresses, as on the activity page. A person with access to
  // this brand only cannot see the team, and is not told who published.
  const { activeOrg } = useOrgContext()
  const { data: names } = await useAsyncData<Record<string, string>>(
    () => `version-names-${activeOrg.value?.id ?? 'none'}`,
    async () => {
      if (!activeOrg.value?.id) return {}
      const res = await organization.listMembers({ query: { organizationId: activeOrg.value.id } })
      return Object.fromEntries(
        (res.data?.members ?? []).flatMap((m) => (m.user?.name ? [[m.userId, m.user.name]] : [])),
      )
    },
    { default: () => ({}), watch: [activeOrg] },
  )

  const toast = useToast()
  const activating = ref(false)
  const activateError = ref<string | null>(null)
  const pending = ref<VersionRow | null>(null)

  async function confirmActivate() {
    if (!pending.value) return
    const { id: versionId, version } = pending.value
    activating.value = true
    activateError.value = null
    try {
      await $fetch(`/api/projects/${props.projectId}/activate`, {
        method: 'POST',
        body: { versionId },
      })
      await refresh()
      pending.value = null
      toast.success(t('toasts.versionActivated', { version }))
      emit('activated')
    } catch (err) {
      // Active-brand cap (riff bfxmm7xktk6xkfanh5eennva): shown as a plan limit.
      const data = (err as { data?: { data?: { code?: string; limit?: number } } }).data?.data
      pending.value = null
      if (data?.code === 'brand_quota_exceeded') {
        toast.info(t('limit.live', { count: data.limit ?? 0 }, data.limit ?? 0))
      } else {
        activateError.value = serverErrorText(t, err, 'versions.activateError')
      }
    } finally {
      activating.value = false
    }
  }

  const published = computed(
    () => data.value?.versions.filter((v) => v.status === 'published') ?? [],
  )
  const draft = computed(() => data.value?.versions.find((v) => v.status === 'draft') ?? null)

  // Token-level diff vs the PREVIOUS published version (UX-audit finding #9).
  // `published` is version-descending, so the predecessor sits at index+1;
  // the oldest version diffs against {} and reads as "everything added".
  function changesFor(index: number) {
    const current = published.value[index]
    const previous = published.value[index + 1]
    return diffTokens(previous?.tokensJson ?? {}, current.tokensJson ?? {})
  }
  const changesByIndex = computed(() => published.value.map((_, i) => changesFor(i)))

  const dateOf = (iso: string) => absoluteDate(new Date(iso), locale.value)

  function publisherOf(v: VersionRow): string | null {
    if (v.publishedByEmail === REDACTED_EMAIL) return t('versions.formerMember')
    const name = v.publishedBy && names.value?.[v.publishedBy]
    if (name || v.publishedByEmail) return name || v.publishedByEmail
    if (v.publishedByKey) return t('versions.byKeyName', { key: v.publishedByKey })
    return v.publishedBy?.startsWith('machine:') ? t('versions.byKey') : null
  }

  const options = computed(() =>
    published.value.map((v) => ({
      value: v.id,
      label: t('versions.name', { version: v.version }),
    })),
  )
  const compareFrom = ref(published.value[1]?.id ?? '')
  const compareTo = ref(published.value[0]?.id ?? '')
  const tokensOf = (id: string) => published.value.find((v) => v.id === id)?.tokensJson ?? {}
  const compared = computed(() =>
    diffTokens(tokensOf(compareFrom.value), tokensOf(compareTo.value)),
  )
</script>

<template>
  <div class="flex flex-col gap-6">
    <header>
      <h2 class="m-0">{{ t('versions.title') }}</h2>
      <p class="m-0 mt-2">{{ t('versions.intro') }}</p>
      <p v-if="draft" class="m-0 mt-2">
        {{ t('versions.draftWaiting', { date: dateOf(draft.createdAt) }) }}
      </p>
    </header>

    <GTAlert v-if="activateError" variant="error" :heading="activateError" />

    <GTEmptyState
      v-if="!published.length"
      :title="t('versions.empty')"
      :text="t('versions.emptyBody')"
      :heading-level="3"
    >
      <GTButton v-if="publishPath" size="sm" @click="navigateTo(publishPath)">
        {{ t('publish.open') }}
      </GTButton>
    </GTEmptyState>

    <ol v-else class="history list-reset">
      <li v-for="(v, index) in published" :key="v.id">
        <!-- The version's own main colour is DATA, so it is bound, not themed. -->
        <span
          class="history__tone"
          :style="fieldStyle(v.tokensJson?.colors?.primary ?? null)"
          aria-hidden="true"
        >
          <ToneBars class="history__bars" :color="v.tokensJson?.colors?.primary ?? null" on-field />
          <b>{{ v.version }}</b>
        </span>
        <div class="history__text">
          <h3 class="m-0">{{ t('versions.name', { version: v.version }) }}</h3>
          <p class="m-0">
            <template v-if="publisherOf(v)">{{ publisherOf(v) }}, </template>
            <time :datetime="v.publishedAt!">{{ dateOf(v.publishedAt!) }}</time>
          </p>
          <p v-if="v.note" class="history__note">{{ v.note }}</p>
          <p v-else class="m-0 text-secondary">{{ t('versions.noNote') }}</p>
          <p v-if="v.acceptedWarnings" class="m-0 text-secondary">
            {{
              t('versions.accepted', { n: v.acceptedWarnings.length }, v.acceptedWarnings.length)
            }}
          </p>
          <GTDetails
            v-if="changesByIndex[index]!.length"
            :summary="
              index === published.length - 1
                ? t('versions.diffFirst', { n: changesByIndex[index]!.length })
                : t(
                    'versions.diffSummary',
                    { n: changesByIndex[index]!.length },
                    changesByIndex[index]!.length,
                  )
            "
          >
            <TokenChangeList :changes="changesByIndex[index]!" />
          </GTDetails>
          <p v-else class="m-0">{{ t('versions.noChanges') }}</p>
        </div>
        <strong v-if="data?.activeVersionId === v.id" class="history__live">
          {{ t('versions.active') }}
        </strong>
        <GTButton v-else-if="canManage" variant="secondary" @click="pending = v">
          {{ t('versions.activate', { version: v.version }) }}
        </GTButton>
      </li>
    </ol>

    <section v-if="published.length > 1" class="flex flex-col gap-4">
      <h2 class="m-0">{{ t('versions.compare') }}</h2>
      <div class="flex flex-wrap gap-4">
        <GTSelect v-model="compareFrom" :label="t('versions.compareFrom')" :options="options" />
        <GTSelect v-model="compareTo" :label="t('versions.compareTo')" :options="options" />
      </div>
      <TokenChangeList v-if="compared.length" :changes="compared" />
      <p v-else class="m-0" role="status">{{ t('versions.compareSame') }}</p>
    </section>

    <GTConfirmDialog
      :open="pending !== null"
      :title="t('versions.confirmTitle', { version: pending?.version ?? '' })"
      :message="t('versions.confirmActivate', { version: pending?.version ?? '' })"
      :confirm-label="t('versions.activate', { version: pending?.version ?? '' })"
      :cancel-label="t('app.cancel')"
      :close-label="t('app.close')"
      :loading="activating"
      @confirm="confirmActivate"
      @update:open="(v: boolean) => !v && (pending = null)"
    />
  </div>
</template>

<style scoped>
  .history {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .history > li {
    display: flex;
    align-items: center;
    gap: 1.5rem;
    margin: 0;
    padding-right: 1.5rem;
    overflow: hidden;
    background: var(--color-surface-raised);
    border: 1px solid var(--color-border-strong);
    border-radius: 6px;
  }

  .history__tone {
    position: relative;
    display: flex;
    flex: none;
    align-items: flex-end;
    align-self: stretch;
    width: clamp(7rem, 24vw, 18rem);
    min-height: 9rem;
    padding: 0.75rem 1rem;
    color: var(--field-ink, var(--color-text));
    background: var(--field, var(--color-surface-alt));
  }

  .history__bars {
    position: absolute;
    inset: 0 0 auto;
    height: 58%;
  }

  .history__tone b {
    position: relative;
    font-size: 3rem;
    font-weight: 600;
    line-height: 1;
  }

  .history__text {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 0.25rem;
    min-width: 0;
    padding: 1rem 0;
    overflow-wrap: anywhere;
  }

  /* The line breaks the person wrote. */
  .history__note {
    margin: 0;
    white-space: pre-line;
  }

  .history__live {
    padding: 0.5rem 0.875rem;
    color: var(--color-on-primary);
    white-space: nowrap;
    background: var(--color-primary);
    border-radius: 4px;
  }

  @media (width <= 640px) {
    .history > li {
      flex-wrap: wrap;
      gap: 0.75rem;
      padding: 0 1rem 1rem;
    }

    .history__tone {
      box-sizing: border-box;
      width: calc(100% + 2rem);
      min-height: 8rem;
      margin: 0 -1rem;
    }

    .history__text {
      flex-basis: 100%;
      padding: 0;
    }
  }
</style>
