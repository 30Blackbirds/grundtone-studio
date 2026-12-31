<script setup lang="ts">
  import { KEY_NAME_MAX } from '~~/lib/limits'
  import { APP_KINDS, type AppKind } from '~~/utils/app-kinds'
  import { keyLabel } from '~~/utils/app-key'
  import { MAX_KEY_DOMAINS, parseKeyDomains } from '~~/utils/key-domains'

  // Makes a key, or changes the name, the kind and the domains of the one in `editing`.
  // Without `canManage` it makes a test key for an app, and offers nothing else.
  const props = defineProps<{
    projectId: string
    canManage: boolean
    open: boolean
    editing?: ApiKeyRow | null
  }>()
  const emit = defineEmits<{
    'update:open': [open: boolean]
    created: [key: NewApiKey]
    changed: []
  }>()
  const { t } = useI18n()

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

  const newName = ref('')
  const firstEnv = () => (props.canManage ? 'live' : 'test')
  const newEnv = ref<'live' | 'test'>(firstEnv())
  // One question for both: what is it that gets connected.
  const kind = ref<AppKind | 'server'>('website')
  const newKeyType = computed(() => (kind.value === 'server' ? 'secret' : 'publishable'))
  const kinds = computed(() =>
    [...APP_KINDS, ...(props.canManage && !props.editing ? (['server'] as const) : [])].map(
      (value) => ({ value, label: t(`appKinds.${value}.label`) }),
    ),
  )
  const newOrigins = ref('')
  // GTInput's model is string-typed even for type="number". Store as string,
  // coerce + clamp at submit time. Default '1000' matches the DB-level default
  // so a no-change user gets the same plan as before this field was editable.
  const newRateLimit = ref<string>(DEFAULT_RATE_LIMIT)
  const saving = ref(false)
  const error = ref<string | null>(null)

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

  async function save() {
    tried.value = true
    if (nameError.value) return
    if (newKeyType.value === 'publishable' && domainError.value) return
    saving.value = true
    error.value = null
    try {
      if (props.editing) {
        await $fetch(`/api/projects/${props.projectId}/api-keys/${props.editing.id}`, {
          method: 'PATCH',
          body: {
            name: newName.value.trim(),
            ...(kind.value !== 'server' && {
              appKind: kind.value,
              allowedOrigins: domains.value.domains,
            }),
          },
        })
        emit('update:open', false)
        emit('changed')
        return
      }
      const key = await $fetch<NewApiKey>(`/api/projects/${props.projectId}/api-keys`, {
        method: 'POST',
        body: {
          name: newName.value.trim(),
          environment: newEnv.value,
          keyType: newKeyType.value,
          ...(kind.value !== 'server' && { appKind: kind.value }),
          allowedOrigins: newKeyType.value === 'publishable' ? domains.value.domains : [],
          // Server validates [1, 1_000_000] and 400s on violation; we
          // coerce + clamp client-side so out-of-range values never round-
          // trip. Also handles scientific notation from the number input.
          rateLimit: coerceRateLimit(newRateLimit.value),
        },
      })
      emit('update:open', false)
      emit('created', key)
    } catch {
      error.value = t(props.editing ? 'apiKeys.editFailed' : 'apiKeys.createFailed')
    } finally {
      saving.value = false
    }
  }

  watch(
    () => props.open,
    (open) => {
      if (!open) return
      error.value = null
      tried.value = false
      newName.value = props.editing?.name ?? ''
      newOrigins.value = props.editing?.allowedOrigins.join('\n') ?? ''
      kind.value = props.editing ? (props.editing.appKind ?? 'server') : 'website'
      newEnv.value = firstEnv()
      newRateLimit.value = DEFAULT_RATE_LIMIT
    },
  )
</script>

<template>
  <GTModal
    :open="open"
    :title="editing ? t('apiKeys.editTitle', { key: keyLabel(editing) }) : t('apiKeys.create')"
    :close-label="t('app.close')"
    @update:open="emit('update:open', $event)"
  >
    <form class="flex flex-col gap-4" novalidate @submit.prevent="save">
      <GTSelect
        v-if="!editing || editing.appKind"
        v-model="kind"
        :label="t('apiKeys.kind')"
        :help-text="t(`appKinds.${kind}.help`)"
        :options="kinds"
        placeholder=""
      />
      <GTInput
        v-model="newName"
        :label="t('apiKeys.name')"
        :help-text="t('apiKeys.nameHelp')"
        :error-text="nameError"
        :maxlength="KEY_NAME_MAX"
        autocomplete="off"
        required
      />
      <GTSelect
        v-if="canManage && !editing"
        v-model="newEnv"
        :label="t('apiKeys.environment')"
        :help-text="newKeyType === 'publishable' ? t('apiKeys.envTooltip') : undefined"
        placeholder=""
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
          v-if="!editing"
          v-model="newRateLimit"
          type="number"
          :label="t('apiKeys.rateLimit')"
          :help-text="t('apiKeys.rateLimitHelp')"
          :min="1"
          :max="1_000_000"
          :step="100"
        />
      </template>
      <GTAlert v-if="error" variant="error" :heading="error" />
      <div class="flex gap-3 justify-end">
        <GTButton type="button" variant="secondary" @click="emit('update:open', false)">
          {{ t('app.cancel') }}
        </GTButton>
        <GTButton type="submit" :loading="saving">{{
          t(editing ? 'apiKeys.save' : 'apiKeys.generate')
        }}</GTButton>
      </div>
    </form>
  </GTModal>
</template>
