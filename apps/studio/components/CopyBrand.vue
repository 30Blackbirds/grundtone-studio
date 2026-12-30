<script setup lang="ts">
  import { FONT_LICENCE_VERSION } from '~~/lib/legal'
  import { BRAND_NAME_MAX } from '~~/lib/limits'
  import { serverErrorText } from '~~/lib/server-errors'
  import type { Tokens } from '~~/server/lib/tokens'

  const props = defineProps<{
    brand: { id: string; name: string }
    team: string
    unsaved: boolean
    open: boolean
  }>()
  const emit = defineEmits<{ 'update:open': [open: boolean]; copied: [slug: string] }>()
  const { t } = useI18n()
  const toast = useToast()

  const name = ref('')
  const nameError = ref('')
  const error = ref<string | null>(null)
  const limit = ref<number | null>(null)
  const saving = ref(false)
  // The brand's own fonts, as they are stored now. null until they are known.
  const fonts = ref<string[] | null>(null)
  const licensed = ref<Record<string, boolean>>({})
  const acceptedAt = ref('')

  watch(name, () => (nameError.value = ''))
  watch(
    () => props.open,
    async (open) => {
      if (!open) return
      name.value = t('brandMenu.copy.suggestion', { name: props.brand.name }).slice(
        0,
        BRAND_NAME_MAX,
      )
      nameError.value = ''
      error.value = null
      limit.value = null
      licensed.value = {}
      fonts.value = null
      try {
        const { draft, active } = await $fetch<
          Record<'draft' | 'active', { tokens: Tokens } | null>
        >(`/api/projects/${props.brand.id}/config`)
        const slots = Object.values((draft ?? active)?.tokens.typography?.slots ?? {})
        fonts.value = [...new Set(slots.flatMap((s) => (s?.source === 'custom' ? [s.family] : [])))]
      } catch (err) {
        fail(err)
      }
    },
  )

  function fail(err: unknown) {
    const failed = err as {
      statusCode?: number
      data?: { data?: { code?: string; limit?: number } }
    }
    const data = failed.data?.data
    if (data?.code === 'name_taken') nameError.value = t('errors.name_taken')
    else if (data?.code === 'quota_exceeded') limit.value = data.limit ?? 0
    else if (failed.statusCode === 404) error.value = t('brandMenu.gone')
    else error.value = serverErrorText(t, err, 'brandMenu.copy.failed')
  }

  function accept(font: string, yes: boolean) {
    licensed.value = { ...licensed.value, [font]: yes }
    acceptedAt.value = new Date().toISOString()
  }

  async function copy() {
    if (!fonts.value) return
    if (!name.value.trim()) {
      nameError.value = t('newBrand.nameMissing')
      return
    }
    const missing = fonts.value.find((font) => !licensed.value[font])
    if (missing) {
      error.value = t('brandMenu.copy.licenceMissing', { font: missing })
      return
    }
    saving.value = true
    error.value = null
    limit.value = null
    try {
      const made = await $fetch<{ name: string; slug: string }>(
        `/api/projects/${props.brand.id}/copy`,
        {
          method: 'POST',
          body: {
            name: name.value,
            ...(fonts.value.length > 0 && {
              fontLicence: { version: FONT_LICENCE_VERSION, acceptedAt: acceptedAt.value },
            }),
          },
        },
      )
      toast.success(t('brandMenu.copy.done', { name: made.name }))
      emit('update:open', false)
      emit('copied', made.slug)
    } catch (err) {
      fail(err)
    } finally {
      saving.value = false
    }
  }
</script>

<template>
  <GTModal
    :open="open"
    :title="t('brandMenu.copy.title', { name: brand.name })"
    :close-label="t('app.close')"
    @update:open="emit('update:open', $event)"
  >
    <form class="flex flex-col gap-4" novalidate @submit.prevent="copy">
      <p class="m-0">{{ t('brandMenu.copy.body') }}</p>
      <p v-if="unsaved" class="m-0">{{ t('brandMenu.copy.unsaved') }}</p>
      <GTInput
        v-model="name"
        :label="t('newBrand.name')"
        :error-text="nameError"
        :maxlength="BRAND_NAME_MAX"
        autocomplete="off"
        required
        block
      />
      <div
        v-for="font in fonts ?? []"
        :key="font"
        role="group"
        :aria-label="font"
        class="flex flex-col gap-2"
      >
        <p class="m-0">{{ t('brandMenu.copy.font', { font }) }}</p>
        <FontLicence
          :model-value="licensed[font] ?? false"
          @update:model-value="accept(font, $event)"
        />
      </div>
      <BrandLimit v-if="limit !== null" kind="brands" :limit="limit" :team="team" />
      <GTAlert v-if="error" variant="error" :heading="error" />
      <div class="flex gap-3 justify-end">
        <GTButton type="button" variant="secondary" @click="emit('update:open', false)">
          {{ t('app.cancel') }}
        </GTButton>
        <GTButton type="submit" :loading="saving" :disabled="!fonts">
          {{ t('brandMenu.copy.action') }}
        </GTButton>
      </div>
    </form>
  </GTModal>
</template>
