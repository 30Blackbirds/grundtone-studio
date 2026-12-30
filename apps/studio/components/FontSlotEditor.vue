<script setup lang="ts">
  // Ét font-slot (Font 1/overskrift eller Font 2/brødtekst — to-slot-
  // revisionen 2026-08-04, forlæg redesign-brand-assets.html). Bibliotek-
  // eller upload-tilstand pr. slot + kuraterede system-fallbacks (nøgler,
  // aldrig fritekst) + kæde-feedback der spejler serverens fontFamilyChain.
  import { FONT_LICENCE_VERSION } from '~~/lib/legal'
  import type { FontSlot } from '~~/server/lib/tokens'
  import { FALLBACK_STACKS, fontChain, type FallbackKey } from '~~/utils/font-chain'

  const props = defineProps<{
    slotKey: 'heading' | 'body'
    projectId: string
    /** Resterende fil-budget UDOVER dette slots egne filer (Allan-loft: 4 i alt). */
    remainingBudget: number
  }>()
  const model = defineModel<FontSlot | null>({ required: true })
  /** A file was stored. Its name can be the same as before. */
  const emit = defineEmits<{ uploaded: [] }>()

  const { t } = useI18n()

  // Spejler server-konstanterne (CURATED_FONT_WEIGHTS) —
  // bevidst en lokal kopi: server/lib/tokens.ts er zod-tung og skal ikke i
  // klient-bundlet. Kontrakten pinnes af server-tests; divergens fanges af
  // schema-validering ved draft-save.
  const CURATED_WEIGHTS: Record<string, number[]> = {
    'IBM Plex Sans': [400, 500, 600, 700],
    Inter: [400, 500, 600, 700, 800],
    'Source Sans 3': [400, 500, 600, 700, 800],
    'Work Sans': [400, 500, 600, 700, 800],
    Manrope: [400, 500, 600, 700, 800],
    'Public Sans': [400, 500, 600, 700, 800],
  }
  const WEIGHTS = [400, 500, 600, 700, 800]
  const FALLBACK_KEYS = Object.keys(FALLBACK_STACKS) as FallbackKey[]

  const mode = ref<'curated' | 'custom'>(model.value?.source ?? 'curated')
  const curatedFamily = ref(
    model.value?.source === 'curated' ? model.value.family : 'IBM Plex Sans',
  )
  const curatedWeights = ref<number[]>(
    model.value?.source === 'curated' ? [...model.value.weights] : [400],
  )
  const customFamily = ref(model.value?.source === 'custom' ? model.value.family : '')
  const customFiles = ref<Record<string, string>>(
    model.value?.source === 'custom' ? { ...model.value.files } : {},
  )
  const customWeight = ref('400')
  // Always asked again: the moment of the tick is part of the proof for the files
  // that follow it, so a tick from an earlier visit cannot stand for them.
  const licenseAccepted = ref(false)
  const licenseAcceptedAt = ref<string | null>(null)
  watch(licenseAccepted, (accepted) => {
    licenseAcceptedAt.value = accepted ? new Date().toISOString() : null
  })
  const fallback1 = ref<FallbackKey>(model.value?.fallbacks[0] ?? 'system-grotesk')
  const fallback2 = ref<FallbackKey | ''>(model.value?.fallbacks[1] ?? '')
  const error = ref<string | null>(null)
  const uploading = ref(false)

  const availableWeights = computed(() => CURATED_WEIGHTS[curatedFamily.value] ?? [400])
  const budgetFull = computed(() => props.remainingBudget <= 0)

  function fallbacks(): FallbackKey[] {
    return fallback2.value ? [fallback1.value, fallback2.value] : [fallback1.value]
  }

  /** Same function as the published file uses, so the two cannot differ. */
  const chain = computed(() => {
    const family = mode.value === 'custom' ? customFamily.value.trim() : curatedFamily.value
    return family ? fontChain(family, fallbacks()) : null
  })

  function emitCurated() {
    if (curatedWeights.value.length === 0) return
    model.value = {
      source: 'curated',
      family: curatedFamily.value,
      weights: [...curatedWeights.value].sort((a, b) => a - b),
      fallbacks: fallbacks(),
    } as FontSlot
  }

  function emitCustom() {
    const weights = Object.keys(customFiles.value)
      .map(Number)
      .sort((a, b) => a - b)
    if (weights.length === 0) {
      model.value = null
      return
    }
    model.value = {
      source: 'custom',
      family: customFamily.value.trim(),
      weights,
      files: { ...customFiles.value },
      fallbacks: fallbacks(),
    } as FontSlot
  }

  const weightOptions = computed(() =>
    availableWeights.value.map((w) => {
      const chosen = curatedWeights.value.includes(w)
      return {
        value: String(w),
        label: t(`brandAssets.weight.${w}`),
        // A font needs one thickness, and all files together have a limit.
        disabled: chosen ? curatedWeights.value.length === 1 : budgetFull.value,
      }
    }),
  )

  function setWeights(values: string[]) {
    curatedWeights.value = values.map(Number)
    emitCurated()
  }

  watch([curatedFamily], () => {
    curatedWeights.value = curatedWeights.value.filter((w) => availableWeights.value.includes(w))
    if (curatedWeights.value.length === 0) curatedWeights.value = [400]
    if (mode.value === 'curated') emitCurated()
  })

  watch([fallback1, fallback2], () => {
    if (mode.value === 'curated') emitCurated()
    else if (Object.keys(customFiles.value).length > 0) emitCustom()
  })

  async function uploadFont(file: File) {
    if (!customFamily.value.trim()) {
      error.value = t('brandAssets.errFamilyFirst')
      return
    }
    if (!licenseAccepted.value || !licenseAcceptedAt.value) {
      error.value = t('brandAssets.errLicenceRequired')
      return
    }
    error.value = null
    uploading.value = true
    try {
      const res = await $fetch<{ file: string; weight: number }>(
        `/api/projects/${props.projectId}/assets/font`,
        {
          method: 'POST',
          body: file,
          query: {
            slot: props.slotKey,
            family: customFamily.value.trim(),
            weight: Number(customWeight.value),
            licenceVersion: FONT_LICENCE_VERSION,
            licenceAcceptedAt: licenseAcceptedAt.value,
          },
        },
      )
      customFiles.value = { ...customFiles.value, [String(res.weight)]: res.file }
      emitCustom()
      emit('uploaded')
    } catch (err) {
      const code = (err as { data?: { data?: { code?: string } } }).data?.data?.code
      error.value =
        code === 'too_large'
          ? t('brandAssets.errTooLarge')
          : code === 'licence_attestation_required' || code === 'licence_version_mismatch'
            ? t('brandAssets.errLicenceRequired')
            : code
              ? t('brandAssets.errFontFormat')
              : t('brandAssets.errNotStored')
    } finally {
      uploading.value = false
    }
  }

  function removeWeight(w: string) {
    customFiles.value = Object.fromEntries(
      Object.entries(customFiles.value).filter(([weight]) => weight !== w),
    )
    emitCustom()
  }

  function switchMode(next: 'curated' | 'custom') {
    mode.value = next
    if (next === 'curated') emitCurated()
    else if (Object.keys(customFiles.value).length > 0) emitCustom()
    else model.value = null
  }
</script>

<template>
  <section class="flex flex-col gap-4">
    <div>
      <h2 class="text-lg mt-0 mb-1">{{ t(`brandAssets.slot.${slotKey}.title`) }}</h2>
      <p class="text-secondary text-sm m-0">{{ t(`brandAssets.slot.${slotKey}.role`) }}</p>
    </div>

    <GTRadioGroup
      :model-value="mode"
      :label="t('brandAssets.modeLabel')"
      :options="[
        { value: 'curated', label: t('brandAssets.modeCurated') },
        { value: 'custom', label: t('brandAssets.modeCustom') },
      ]"
      @update:model-value="(v) => switchMode(v as 'curated' | 'custom')"
    />

    <template v-if="mode === 'curated'">
      <GTSelect
        v-model="curatedFamily"
        block
        :label="t('brandAssets.familyLabel')"
        :options="Object.keys(CURATED_WEIGHTS).map((f) => ({ value: f, label: f }))"
      />
      <GTCheckboxGroup
        :model-value="curatedWeights.map(String)"
        :label="t('brandAssets.weightsLabel')"
        :help-text="budgetFull ? t('brandAssets.budgetFull') : t('brandAssets.weightsHint')"
        :options="weightOptions"
        @update:model-value="setWeights"
      />
    </template>

    <template v-else>
      <GTInput v-model="customFamily" block :label="t('brandAssets.customFamilyLabel')" />
      <!-- 🔴 The words of the declaration are fixed by legal, and stand alone in the
           label: help and link are outside it, because a long text at a checkbox is
           not read. Its two parts, the right to use the font AND to let it be sent to
           visitors, must never be merged or shortened. A desktop licence gives the
           first, so the second carries the declaration. -->
      <GTCheckbox v-model="licenseAccepted" :label="t('brandAssets.license')" />
      <p class="text-secondary text-sm m-0">
        {{ t('brandAssets.licenseHelp') }}
        <NuxtLink to="/legal">{{ t('brandAssets.licenseMore') }}</NuxtLink>
      </p>
      <p v-if="budgetFull" class="m-0">{{ t('brandAssets.budgetFull') }}</p>
      <template v-else-if="licenseAccepted">
        <GTSelect
          v-model="customWeight"
          block
          :label="t('brandAssets.weightForFile')"
          :options="WEIGHTS.map((w) => ({ value: String(w), label: t(`brandAssets.weight.${w}`) }))"
        />
        <p v-if="uploading" class="m-0" role="status">{{ t('brandAssets.uploading') }}</p>
        <AssetUpload
          v-else
          :label="t('brandAssets.fontFile')"
          accept=".woff2,font/woff2"
          :help="t('brandAssets.fontRules')"
          :error="error"
          @file="uploadFont"
          @too-large="error = t('brandAssets.errTooLarge')"
        />
      </template>
      <ul v-if="Object.keys(customFiles).length > 0" class="brand-lines list-reset">
        <li v-for="(file, w) in customFiles" :key="w">
          <span>
            {{ t(`brandAssets.weight.${w}`) }}
            <code class="text-sm">{{ file }}</code>
          </span>
          <GTButton
            variant="secondary"
            size="sm"
            :aria-label="t('brandAssets.removeWeight', { weight: t(`brandAssets.weight.${w}`) })"
            @click="removeWeight(String(w))"
          >
            {{ t('brandAssets.remove') }}
          </GTButton>
        </li>
      </ul>
    </template>

    <GTDetails :summary="t('brandAssets.fallbackTitle')" variant="subtle">
      <div class="flex flex-col gap-4">
        <p class="m-0">{{ t(`brandAssets.slot.${slotKey}.fallbackExpl`) }}</p>
        <GTSelect
          v-model="fallback1"
          block
          :label="t('brandAssets.fallback1')"
          :options="FALLBACK_KEYS.map((k) => ({ value: k, label: t(`brandAssets.stacks.${k}`) }))"
        />
        <GTSelect
          v-model="fallback2"
          block
          :label="t('brandAssets.fallback2')"
          :options="[
            { value: '', label: t('brandAssets.fallbackNone') },
            ...FALLBACK_KEYS.filter((k) => k !== fallback1).map((k) => ({
              value: k,
              label: t(`brandAssets.stacks.${k}`),
            })),
          ]"
        />
        <code v-if="chain" class="text-sm">font-family: {{ chain }};</code>
      </div>
    </GTDetails>
  </section>
</template>
