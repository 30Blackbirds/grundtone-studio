<script setup lang="ts">
  import { KEY_NAME_MAX } from '~~/lib/limits'
  import { MAX_KEY_DOMAINS, parseKeyDomains } from '~~/utils/key-domains'

  // Without `canManage` it makes a test key for an app, and offers nothing else.
  const props = defineProps<{ projectId: string; canManage: boolean; open: boolean }>()
  const emit = defineEmits<{ 'update:open': [open: boolean]; created: [key: NewApiKey] }>()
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
  const newKeyType = ref<'publishable' | 'secret'>('publishable')
  const newOrigins = ref('')
  // GTInput's model is string-typed even for type="number". Store as string,
  // coerce + clamp at submit time. Default '1000' matches the DB-level default
  // so a no-change user gets the same plan as before this field was editable.
  const newRateLimit = ref<string>(DEFAULT_RATE_LIMIT)
  const creating = ref(false)
  const createError = ref<string | null>(null)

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
      const key = await $fetch<NewApiKey>(`/api/projects/${props.projectId}/api-keys`, {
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
      })
      emit('update:open', false)
      newOrigins.value = ''
      newName.value = ''
      newEnv.value = firstEnv()
      newKeyType.value = 'publishable'
      newRateLimit.value = DEFAULT_RATE_LIMIT
      emit('created', key)
    } catch {
      createError.value = t('apiKeys.createFailed')
    } finally {
      creating.value = false
    }
  }

  watch(
    () => props.open,
    (open) => {
      if (!open) return
      createError.value = null
      tried.value = false
    },
  )
</script>

<template>
  <GTModal
    :open="open"
    :title="t('apiKeys.create')"
    :close-label="t('app.close')"
    @update:open="emit('update:open', $event)"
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
        <GTButton type="button" variant="secondary" @click="emit('update:open', false)">
          {{ t('app.cancel') }}
        </GTButton>
        <GTButton type="submit" :loading="creating">{{ t('apiKeys.generate') }}</GTButton>
      </div>
    </form>
  </GTModal>
</template>
