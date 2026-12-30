<script setup lang="ts">
  import { keyLabel, showsDraft } from '~~/utils/app-key'
  import { stylesheetLink } from '~~/utils/install-snippets'

  // The way from a saved draft to seeing it in the person's own app: a test key,
  // the code, and whether the app has asked. For editors; the page asks first.
  const props = defineProps<{
    projectId: string
    /** The address of the brand, without a part. */
    base: string
    hasDraft: boolean
    unsaved: boolean
    liveVersion: number | null
  }>()
  const { t, locale } = useI18n()
  const cdnBase = useCdnBase()

  const { keys, refresh } = await useApiKeys(props.projectId)
  const testKeys = computed(() => keys.value.filter((k) => showsDraft(k) && !k.revokedAt))
  const chosenId = ref<string | null>(null)
  const chosen = computed(
    () => testKeys.value.find((k) => k.id === chosenId.value) ?? testKeys.value[0] ?? null,
  )

  const showForm = ref(false)
  const editing = ref<ApiKeyRow | null>(null)
  function openForm(key: ApiKeyRow | null) {
    editing.value = key
    showForm.value = true
  }
  const created = ref<NewApiKey | null>(null)
  async function onCreated(key: NewApiKey) {
    created.value = key
    await refresh()
    chosenId.value = key.id
  }

  // Only a key that was just made is known in full. For any other the code says
  // where the key goes: the start of one looks ready and fails.
  const wholeKey = computed(() =>
    created.value && created.value.id === chosen.value?.id ? created.value.plaintext : null,
  )
  const code = computed(() =>
    stylesheetLink({
      cdnBase: cdnBase.value,
      sampleKey: wholeKey.value ?? t('install.keyPlace'),
    }),
  )

  const { activity, failing } = useKeyActivity(
    props.projectId,
    computed(() => chosen.value?.id ?? null),
    refresh,
  )
  const time = (iso: string) =>
    new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'medium' }).format(
      new Date(iso),
    )
  const seen = computed(() => {
    if (failing.value) {
      return {
        variant: 'warning' as const,
        icon: 'alert-triangle',
        heading: t('tryDraft.failing'),
        body: t('tryDraft.failingBody'),
      }
    }
    const call = activity.value
    if (!call) {
      return { variant: 'info' as const, icon: 'clock', heading: t('tryDraft.checking'), body: '' }
    }
    if (!call.lastUsedAt) {
      return {
        variant: 'info' as const,
        icon: 'clock',
        heading: t('tryDraft.waiting'),
        body: t('tryDraft.waitingBody'),
      }
    }
    const at = time(call.lastUsedAt)
    if (call.refused) {
      return {
        variant: 'error' as const,
        icon: 'alert-circle',
        heading: t('tryDraft.refused', { domain: call.domain ?? '' }),
        body: t('tryDraft.refusedBody', { time: at }),
      }
    }
    return {
      variant: 'success' as const,
      icon: 'check-circle',
      heading: t('tryDraft.asked'),
      body: call.domain ? t('tryDraft.atFrom', { time: at, domain: call.domain }) : at,
    }
  })
</script>

<template>
  <div class="flex flex-col gap-8">
    <header class="flex flex-col gap-3">
      <h2 class="m-0">{{ t('tryDraft.title') }}</h2>
      <p class="m-0">{{ t('tryDraft.intro') }}</p>
      <GTAlert v-if="unsaved" variant="info" :heading="t('tryDraft.unsaved')" />
      <GTAlert v-else-if="!hasDraft && liveVersion === null" variant="info">
        {{ t('tryDraft.nothing') }}
        <NuxtLink :to="`${base}/theme`">{{ t('tryDraft.toTheme') }}</NuxtLink>
      </GTAlert>
      <GTAlert v-else-if="!hasDraft" variant="info">
        {{ t('tryDraft.noDraft', { version: liveVersion }) }}
        <NuxtLink :to="`${base}/theme`">{{ t('tryDraft.toTheme') }}</NuxtLink>
      </GTAlert>
    </header>

    <GTEmptyState
      v-if="!chosen"
      :title="t('tryDraft.noKeys')"
      :text="t('tryDraft.noKeysBody')"
      :heading-level="3"
    >
      <GTButton @click="openForm(null)">{{ t('tryDraft.make') }}</GTButton>
    </GTEmptyState>

    <template v-else>
      <section class="flex flex-col gap-4">
        <h3 class="m-0">{{ t('tryDraft.keyTitle') }}</h3>
        <NewKeyNotice
          v-if="created"
          :key="created.id"
          :plaintext="created.plaintext"
          @close="created = null"
        />
        <GTSelect
          v-if="testKeys.length > 1"
          :model-value="chosen.id"
          :label="t('tryDraft.choose')"
          :options="
            testKeys.map((k) => ({
              value: k.id,
              label: k.name ? `${k.name}, ${k.keyPrefix}…` : keyLabel(k),
            }))
          "
          @update:model-value="chosenId = String($event)"
        />
        <p v-else class="m-0">
          <strong>{{ keyLabel(chosen) }}</strong>
          <template v-if="chosen.name">, {{ chosen.keyPrefix }}…</template>
        </p>
        <p class="m-0">
          {{ t('tryDraft.worksOn') }}:
          {{ chosen.allowedOrigins.join(', ') || t('apiKeys.anyOrigin').toLowerCase() }}
        </p>
        <div class="flex flex-wrap gap-3">
          <GTButton variant="secondary" @click="openForm(chosen)">
            {{ t('tryDraft.edit') }}
          </GTButton>
          <!-- Not while a new key is open: making another would hide it for good. -->
          <GTButton v-if="!created" variant="secondary" @click="openForm(null)">
            {{ t('tryDraft.make') }}
          </GTButton>
        </div>
      </section>

      <section class="flex flex-col gap-4">
        <h3 class="m-0">{{ t('tryDraft.codeTitle') }}</h3>
        <p class="m-0">
          {{
            wholeKey
              ? t('tryDraft.codeKey')
              : t('tryDraft.codeOld', { place: t('install.keyPlace') })
          }}
        </p>
        <CodeBlock :code="code" language="html" label="index.html" />
      </section>

      <section class="flex flex-col gap-4">
        <h3 class="m-0">{{ t('tryDraft.seenTitle') }}</h3>
        <!-- One region that stays, so each new message is read out. The alert has a
             role of its own that changes with the variant, and would say it twice. -->
        <div role="status">
          <GTAlert
            role="presentation"
            :variant="seen.variant"
            :icon="seen.icon"
            :heading="seen.heading"
          >
            {{ seen.body }}
          </GTAlert>
        </div>
      </section>
    </template>

    <KeyDialog
      v-model:open="showForm"
      :project-id="projectId"
      :can-manage="false"
      :editing="editing"
      @created="onCreated"
      @changed="refresh"
    />
  </div>
</template>
