<script setup lang="ts">
  import { keyLabel, showsDraft } from '~~/utils/app-key'
  import { absoluteDate, dayOnly, relativeTime } from '~~/utils/relative-time'

  // Everyone who gets here can edit the brand. Without `canManage` they have the
  // test keys only: the server sends no others and makes no others for them.
  const props = defineProps<{
    projectId: string
    canManage: boolean
    /** The address of the brand, without a part. */
    base: string
    /** Something is live, so a live key has something to give. */
    published: boolean
  }>()
  const { t, locale } = useI18n()

  const { keys, refresh } = await useApiKeys(props.projectId)

  const toast = useToast()
  const showForm = ref(false)
  const editing = ref<ApiKeyRow | null>(null)
  function openForm(id?: unknown) {
    editing.value = keys.value.find((k) => k.id === id) ?? null
    showForm.value = true
  }
  async function onChanged() {
    await refresh()
    toast.success(t('toasts.keyChanged'))
  }

  // Shown ONCE, on the page and not inside the dialog, which a reflexive Escape
  // would close with the key still unseen.
  const created = ref<NewApiKey | null>(null)

  async function onCreated(key: NewApiKey) {
    created.value = key
    await refresh()
  }

  const stopping = ref<ApiKeyRow | null>(null)
  const revoking = ref(false)
  const revokeFailed = ref(false)

  function askToStop(id: unknown) {
    revokeFailed.value = false
    stopping.value = keys.value.find((k) => k.id === id) ?? null
  }

  async function confirmRevoke() {
    if (!stopping.value) return
    revoking.value = true
    revokeFailed.value = false
    try {
      await $fetch(`/api/projects/${props.projectId}/api-keys/${stopping.value.id}`, {
        method: 'DELETE',
      })
      await refresh()
      stopping.value = null
      toast.success(t('toasts.keyRevoked'))
    } catch {
      // Said inside the dialog, which stays open so it can be tried again.
      revokeFailed.value = true
    } finally {
      revoking.value = false
    }
  }

  const activeKeys = computed(() => keys.value.filter((k) => !k.revokedAt))
  const revokedKeys = computed(() => keys.value.filter((k) => k.revokedAt))

  const day = (iso: string) => dayOnly(new Date(iso), locale.value)
  const exact = (iso: string) => absoluteDate(new Date(iso), locale.value)
  // A test key's last use is saved at once. For any other it is written at most
  // once an hour, so the time can be that much too old and is not said as exact.
  const HOUR = 3_600_000
  function lastUsed(k: ApiKeyRow): string {
    if (!k.lastUsedAt) return t('apiKeys.neverUsed')
    const used = new Date(k.lastUsedAt)
    const now = new Date()
    const when = relativeTime(used, now, locale.value)
    if (showsDraft(k)) return when
    return now.getTime() - used.getTime() < HOUR
      ? t('apiKeys.usedLastHour')
      : t('apiKeys.usedAbout', { when })
  }
  const kindOf = (k: ApiKeyRow) => t(`appKinds.${k.appKind ?? 'server'}.label`)

  const keyRows = computed(() =>
    activeKeys.value.map((k) => ({
      id: k.id,
      key: keyLabel(k),
      start: k.name ? `${k.keyPrefix}…` : '',
      kind: kindOf(k),
      env: t(k.environment === 'live' ? 'apiKeys.envLive' : 'apiKeys.envTest'),
      domains:
        k.keyType === 'secret'
          ? t('apiKeys.domainsServer')
          : k.allowedOrigins.join(', ') || t('apiKeys.anyOrigin'),
      limit: k.keyType === 'secret' ? '' : t('apiKeys.rateLimitBadge', { n: k.rateLimit }),
      lastUsedAt: k.lastUsedAt,
      lastUsed: lastUsed(k),
      created: day(k.createdAt),
    })),
  )

  // Only a key shown in full can go into the snippet. The start of a stored key
  // would make code that looks ready and fails. Server keys never go to a CDN.
  const snippetKey = computed(() =>
    created.value?.keyType === 'publishable' ? created.value.plaintext : null,
  )
  // From the list when it is there: the kind can be changed while the code is open.
  const createdRow = computed(() => keys.value.find((k) => k.id === created.value?.id))
  // A new test key works at once: it gets the draft.
  const createdTest = computed(() => Boolean(createdRow.value && showsDraft(createdRow.value)))
  const publishPath = computed(() =>
    props.published || createdTest.value ? undefined : `${props.base}/publish`,
  )
</script>

<template>
  <div class="flex flex-col gap-8">
    <section class="flex flex-col gap-4">
      <header class="flex flex-wrap gap-3 justify-between items-center">
        <h2 class="m-0">{{ t('apiKeys.title') }}</h2>
        <GTButton v-if="activeKeys.length" @click="openForm()">
          {{ t('apiKeys.create') }}
        </GTButton>
      </header>
      <p class="m-0">{{ t(canManage ? 'apiKeys.intro' : 'apiKeys.testOnly') }}</p>

      <NewKeyNotice v-if="created" :plaintext="created.plaintext" @close="created = null">
        <InstallSnippet
          v-if="snippetKey"
          :api-key="snippetKey"
          :kind="createdRow?.appKind ?? created.appKind ?? undefined"
          :draft="createdTest"
          :publish-path="publishPath"
        />
      </NewKeyNotice>

      <GTTable
        v-if="activeKeys.length"
        :caption="t('apiKeys.active')"
        :columns="[
          { key: 'key', label: t('apiKeys.colKey') },
          { key: 'kind', label: t('apiKeys.colKind') },
          { key: 'env', label: t('apiKeys.colEnv') },
          { key: 'domains', label: t('apiKeys.colDomains') },
          { key: 'lastUsed', label: t('apiKeys.colLastUsed') },
          { key: 'created', label: t('apiKeys.colCreated') },
          { key: 'actions', label: t('apiKeys.colActions'), labelHidden: true },
        ]"
        :rows="keyRows"
        responsive
        stack-below="lg"
      >
        <template #cell-key="{ row }">
          <span class="api-key__lines">
            <strong v-if="row.start">{{ row.key }}</strong>
            <code class="api-key">{{ row.start || row.key }}</code>
          </span>
        </template>
        <template #cell-domains="{ row }">
          <span class="api-key__lines">
            {{ row.domains }}
            <span v-if="row.limit" class="text-secondary text-sm">{{ row.limit }}</span>
          </span>
        </template>
        <template #cell-lastUsed="{ row }">
          <time
            v-if="row.lastUsedAt"
            :datetime="String(row.lastUsedAt)"
            :title="exact(String(row.lastUsedAt))"
            >{{ row.lastUsed }}</time
          >
          <template v-else>{{ row.lastUsed }}</template>
        </template>
        <template #cell-actions="{ row }">
          <span class="flex flex-wrap gap-2 justify-end">
            <GTButton variant="secondary" size="sm" @click="openForm(row.id)">
              {{ t('apiKeys.edit') }}<span class="visually-hidden"> {{ row.key }}</span>
            </GTButton>
            <GTButton variant="secondary" size="sm" @click="askToStop(row.id)">
              {{ t('apiKeys.revoke') }}<span class="visually-hidden"> {{ row.key }}</span>
            </GTButton>
          </span>
        </template>
      </GTTable>
      <GTEmptyState
        v-else
        :title="t('apiKeys.empty')"
        :text="t('apiKeys.emptyBody')"
        :heading-level="3"
      >
        <GTButton @click="openForm()">{{ t('apiKeys.create') }}</GTButton>
      </GTEmptyState>

      <GTDetails :summary="t('help.keysHelp.summary')" variant="subtle">
        <ul class="m-0 pl-4 flex flex-col gap-2">
          <li>{{ t('help.keysHelp.pk') }}</li>
          <li>
            {{ t('help.keysHelp.test') }}
            <NuxtLink :to="`${base}/try`">{{ t('tryDraft.title') }}</NuxtLink>
          </li>
          <li>{{ t('help.keysHelp.domains') }}</li>
          <li v-if="canManage">{{ t('help.keysHelp.sk') }}</li>
        </ul>
      </GTDetails>
    </section>

    <section v-if="revokedKeys.length">
      <h2 class="mt-0">{{ t('apiKeys.revoked') }}</h2>
      <ul class="brand-lines list-reset">
        <li v-for="k in revokedKeys" :key="k.id">
          <code class="api-key">{{ k.keyPrefix }}…</code>
          <span v-if="k.name">{{ k.name }}</span>
          <span>{{ t('apiKeys.revokedOn', { date: day(k.revokedAt!) }) }}</span>
        </li>
      </ul>
    </section>

    <InstallSnippet v-if="!snippetKey" :api-key="null" :publish-path="publishPath" />

    <section class="flex flex-col gap-4">
      <h2 class="m-0">{{ t('apiKeys.projectId') }}</h2>
      <GTCopyBox
        :value="projectId"
        :hint="t('apiKeys.projectIdHelp')"
        variant="secondary"
        :copy-text="t('apiKeys.copy')"
        :copied-text="t('apiKeys.copied')"
        :failed-text="t('apiKeys.copyFailed')"
        :failed-hint="t('apiKeys.copyFailedHint')"
      />
    </section>

    <KeyDialog
      v-model:open="showForm"
      :project-id="projectId"
      :can-manage="canManage"
      :editing="editing"
      @created="onCreated"
      @changed="onChanged"
    />

    <GTConfirmDialog
      :open="stopping !== null"
      :title="t('apiKeys.confirmRevokeTitle', { key: stopping ? keyLabel(stopping) : '' })"
      :confirm-label="t('apiKeys.revoke')"
      :cancel-label="t('app.cancel')"
      :close-label="t('app.close')"
      destructive
      :loading="revoking"
      @confirm="confirmRevoke"
      @update:open="(v: boolean) => !v && (stopping = null)"
    >
      <div class="flex flex-col gap-3">
        <p class="m-0">{{ t('apiKeys.confirmRevoke') }}</p>
        <p v-if="stopping?.keyType === 'publishable'" class="m-0">
          {{ t('apiKeys.confirmRevokeCopies') }}
        </p>
        <p class="m-0">
          {{
            stopping?.lastUsedAt
              ? t('apiKeys.confirmLastUsed', { when: lastUsed(stopping) })
              : t('apiKeys.neverUsed')
          }}
        </p>
        <GTAlert v-if="revokeFailed" variant="error" :heading="t('apiKeys.revokeFailed')" />
      </div>
    </GTConfirmDialog>
  </div>
</template>

<style scoped>
  /* A key is one word with no place to break, so it has to break anywhere. */
  .api-key,
  .api-key__lines {
    overflow-wrap: anywhere;
  }

  .api-key__lines {
    display: flex;
    flex-direction: column;
  }
</style>
