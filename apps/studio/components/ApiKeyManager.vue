<script setup lang="ts">
  import { KEY_NAME_MAX } from '~~/lib/limits'
  import { keyLabel } from '~~/utils/app-key'
  import { MAX_KEY_DOMAINS, parseKeyDomains } from '~~/utils/key-domains'
  import { absoluteDate, dayOnly, relativeTime } from '~~/utils/relative-time'

  // Everyone who gets here can edit the brand. Without `canManage` they have the
  // test keys only: the server sends no others and makes no others for them.
  const props = defineProps<{ projectId: string; canManage: boolean }>()
  const { t, locale } = useI18n()

  interface ApiKeyRow {
    id: string
    name: string | null
    keyPrefix: string
    keyType: 'publishable' | 'secret'
    environment: 'live' | 'test'
    allowedOrigins: string[]
    rateLimit: number
    lastUsedAt: string | null
    revokedAt: string | null
    createdAt: string
  }

  const { data: keys, refresh } = await useAsyncData<ApiKeyRow[]>(
    () => `api-keys-${props.projectId}`,
    () =>
      $fetch<ApiKeyRow[]>(`/api/projects/${props.projectId}/api-keys`, {
        headers: useRequestHeaders(['cookie']),
      }),
    { default: () => [] },
  )

  const DEFAULT_INT_RATE_LIMIT = 1000
  const MAX_RATE_LIMIT = 1_000_000
  const DEFAULT_RATE_LIMIT = String(DEFAULT_INT_RATE_LIMIT)

  // Coerce the user's input safely. parseInt('1e6') returns 1 (it stops at
  // the 'e'), and the number input legitimately emits scientific notation
  // for large values — so Number() handles that. NaN / Infinity fall back
  // to the default. Result is clamped to [1, MAX] so out-of-range values
  // never reach the server (which 400s on min/max violations).
  function coerceRateLimit(v: string): number {
    const n = Number(v)
    if (!Number.isFinite(n)) return DEFAULT_INT_RATE_LIMIT
    return Math.max(1, Math.min(MAX_RATE_LIMIT, Math.floor(n)))
  }

  const showCreate = ref(false)
  const newName = ref('')
  const firstEnv = () => (props.canManage ? 'live' : 'test')
  const newEnv = ref<'live' | 'test'>(firstEnv())
  const newKeyType = ref<'publishable' | 'secret'>('publishable')
  const newOrigins = ref('')
  // GTInput's model is string-typed even for type="number". Store as string,
  // coerce + clamp at submit time. Default '1000' matches the DB-level default
  // so a no-change user gets the same plan as before this field was editable.
  const newRateLimit = ref<string>(DEFAULT_RATE_LIMIT)
  const creating = ref(false)
  const createError = ref<string | null>(null)
  const createdPlaintext = ref<string | null>(null)
  // Carried alongside the plaintext so the install snippet (CDN-only) never
  // renders a secret key, which is a server/CLI credential, not a URL token.
  const createdKeyType = ref<'publishable' | 'secret'>('publishable')
  const copied = ref(false)
  const askBeforeClosing = ref(false)

  const domains = computed(() => parseKeyDomains(newOrigins.value))
  const tried = ref(false)
  const domainError = computed(() => {
    if (!tried.value) return ''
    if (domains.value.wrong.length) {
      return t('apiKeys.domainWrong', { domain: domains.value.wrong.join(', ') })
    }
    return domains.value.domains.length > MAX_KEY_DOMAINS
      ? t('apiKeys.domainsTooMany', { max: MAX_KEY_DOMAINS })
      : ''
  })

  const nameError = computed(() => {
    const length = newName.value.trim().length
    return tried.value && (length === 0 || length > KEY_NAME_MAX)
      ? t('apiKeys.nameNeeded', { max: KEY_NAME_MAX })
      : ''
  })

  async function createKey() {
    tried.value = true
    if (nameError.value) return
    if (newKeyType.value === 'publishable' && domainError.value) return
    creating.value = true
    createError.value = null
    try {
      const res = await $fetch<{ plaintext: string; keyPrefix: string; keyType: string }>(
        `/api/projects/${props.projectId}/api-keys`,
        {
          method: 'POST',
          body: {
            name: newName.value.trim(),
            environment: newEnv.value,
            keyType: newKeyType.value,
            allowedOrigins: newKeyType.value === 'publishable' ? domains.value.domains : [],
            // Server validates [1, 1_000_000] and 400s on violation; we
            // coerce + clamp client-side so out-of-range values never round-
            // trip. Also handles scientific notation from the number input.
            rateLimit: coerceRateLimit(newRateLimit.value),
          },
        },
      )
      createdPlaintext.value = res.plaintext
      createdKeyType.value = newKeyType.value
      copied.value = false
      // The secret is shown ONCE, on the page — not inside the
      // modal, which a reflexive Escape would close with the key still unseen.
      showCreate.value = false
      newOrigins.value = ''
      newName.value = ''
      newEnv.value = firstEnv()
      newKeyType.value = 'publishable'
      newRateLimit.value = DEFAULT_RATE_LIMIT
      await refresh()
    } catch {
      createError.value = t('apiKeys.createFailed')
    } finally {
      creating.value = false
    }
  }

  // The key cannot be shown again, so closing it uncopied asks once.
  function closeCreated() {
    if (copied.value) createdPlaintext.value = null
    else askBeforeClosing.value = true
  }
  function closeUncopied() {
    askBeforeClosing.value = false
    createdPlaintext.value = null
  }

  function openCreate() {
    createError.value = null
    tried.value = false
    showCreate.value = true
  }

  const toast = useToast()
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
  const lastUsed = (iso: string | null) =>
    iso ? relativeTime(new Date(iso), new Date(), locale.value) : t('apiKeys.neverUsed')
  const kindOf = (k: ApiKeyRow) =>
    k.keyType === 'secret' ? t('apiKeys.kindServer') : t('apiKeys.kindApp')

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
      created: day(k.createdAt),
    })),
  )

  // Only a key shown in full can go into the snippet. The start of a stored key
  // would make code that looks ready and fails. Server keys never go to a CDN.
  const snippetKey = computed(() =>
    createdKeyType.value === 'publishable' ? createdPlaintext.value : null,
  )
</script>

<template>
  <div class="flex flex-col gap-8">
    <section class="flex flex-col gap-4">
      <header class="flex flex-wrap gap-3 justify-between items-center">
        <h2 class="m-0">{{ t('apiKeys.title') }}</h2>
        <GTButton v-if="activeKeys.length" @click="openCreate">
          {{ t('apiKeys.create') }}
        </GTButton>
      </header>
      <p class="m-0">{{ t(canManage ? 'apiKeys.intro' : 'apiKeys.testOnly') }}</p>

      <!-- The new key stands on the page and not in the dialog, which a
           reflexive Escape would close with the key still unseen. -->
      <GTAlert v-if="createdPlaintext" variant="warning" :heading="t('apiKeys.shownOnce')">
        <div class="flex flex-col gap-4">
          <GTCopyBox
            :value="createdPlaintext"
            :hint="t('apiKeys.shownOnceBody')"
            :copy-text="t('apiKeys.copy')"
            :copied-text="t('apiKeys.copied')"
            :failed-text="t('apiKeys.copyFailed')"
            :failed-hint="t('apiKeys.copyFailedHint')"
            @copied="copied = true"
          />
          <InstallSnippet v-if="snippetKey" :api-key="snippetKey" />
          <div>
            <GTButton variant="secondary" @click="closeCreated">{{
              t('apiKeys.dismiss')
            }}</GTButton>
          </div>
        </div>
      </GTAlert>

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
            >{{ lastUsed(String(row.lastUsedAt)) }}</time
          >
          <template v-else>{{ lastUsed(null) }}</template>
        </template>
        <template #cell-actions="{ row }">
          <GTButton variant="secondary" size="sm" @click="askToStop(row.id)">
            {{ t('apiKeys.revoke') }}<span class="visually-hidden"> {{ row.key }}</span>
          </GTButton>
        </template>
      </GTTable>
      <GTEmptyState
        v-else
        :title="t('apiKeys.empty')"
        :text="t('apiKeys.emptyBody')"
        :heading-level="3"
      >
        <GTButton @click="openCreate">{{ t('apiKeys.create') }}</GTButton>
      </GTEmptyState>

      <GTDetails :summary="t('help.keysHelp.summary')" variant="subtle">
        <ul class="m-0 pl-4 flex flex-col gap-2">
          <li>{{ t('help.keysHelp.pk') }}</li>
          <li>{{ t('help.keysHelp.test') }}</li>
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

    <InstallSnippet v-if="!snippetKey" :api-key="null" />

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

    <GTModal
      :open="showCreate"
      :title="t('apiKeys.create')"
      :close-label="t('app.close')"
      @update:open="showCreate = $event"
    >
      <form class="flex flex-col gap-4" novalidate @submit.prevent="createKey">
        <GTInput
          v-model="newName"
          :label="t('apiKeys.name')"
          :help-text="t('apiKeys.nameHelp')"
          :error-text="nameError"
          :maxlength="KEY_NAME_MAX"
          autocomplete="off"
          required
        />
        <GTRadioGroup
          v-if="canManage"
          v-model="newKeyType"
          :label="t('apiKeys.keyType')"
          :options="[
            {
              value: 'publishable',
              label: t('apiKeys.typePublishable'),
              hint: t('apiKeys.typePublishableHint'),
            },
            { value: 'secret', label: t('apiKeys.typeSecret'), hint: t('apiKeys.typeSecretHint') },
          ]"
        />
        <GTSelect
          v-if="canManage"
          v-model="newEnv"
          :label="t('apiKeys.environment')"
          :help-text="newKeyType === 'publishable' ? t('apiKeys.envTooltip') : undefined"
          :options="[
            { value: 'live', label: t('apiKeys.envLive') },
            { value: 'test', label: t('apiKeys.envTest') },
          ]"
        />
        <!-- Domains and the limit are about the CDN, which a server key never uses. -->
        <template v-if="newKeyType !== 'secret'">
          <GTTextarea
            v-model="newOrigins"
            :label="t('apiKeys.allowedOrigins')"
            :help-text="
              domains.domains.length ? t('apiKeys.allowedOriginsHelp') : t('apiKeys.noDomainsHelp')
            "
            :error-text="domainError"
            placeholder="acme.com&#10;*.acme.com"
            :rows="3"
          />
          <GTInput
            v-model="newRateLimit"
            type="number"
            :label="t('apiKeys.rateLimit')"
            :help-text="t('apiKeys.rateLimitHelp')"
            :min="1"
            :max="1_000_000"
            :step="100"
          />
        </template>
        <GTAlert v-if="createError" variant="error" :heading="createError" />
        <div class="flex gap-3 justify-end">
          <GTButton type="button" variant="secondary" @click="showCreate = false">
            {{ t('app.cancel') }}
          </GTButton>
          <GTButton type="submit" :loading="creating">{{ t('apiKeys.generate') }}</GTButton>
        </div>
      </form>
    </GTModal>

    <GTConfirmDialog
      :open="askBeforeClosing"
      :title="t('apiKeys.closeUncopiedTitle')"
      :message="t('apiKeys.closeUncopiedBody')"
      :confirm-label="t('apiKeys.closeUncopied')"
      :cancel-label="t('apiKeys.keepOpen')"
      :close-label="t('app.close')"
      @confirm="closeUncopied"
      @update:open="askBeforeClosing = $event"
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
        <p class="m-0">
          {{
            stopping?.lastUsedAt
              ? t('apiKeys.confirmLastUsed', { when: lastUsed(stopping.lastUsedAt) })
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
