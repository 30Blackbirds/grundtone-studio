<script setup lang="ts">
  // The font of one kind of text: none, one from the library or the brand's own
  // files, and what a page shows until it is there.
  import { FontFileError, toWoff2 } from '~~/lib/font-to-woff2'
  import { FONT_LICENCE_VERSION } from '~~/lib/legal'
  import { MAX_FONT_SOURCE_BYTES } from '~~/lib/limits'
  import type { FontSlot } from '~~/server/lib/tokens'
  import {
    FALLBACK_STACKS,
    fontChain,
    usualFallback,
    type FallbackKey,
    type FontSlotKey,
  } from '@grundtone-studio/brand-fonts'
  import {
    familiesFor,
    FONT_LIBRARY,
    FONT_WEIGHTS,
    readFontName,
    type LibraryFamily,
  } from '~~/utils/fonts'

  const props = defineProps<{
    slotKey: FontSlotKey
    projectId: string
    /** The files the brand can have on top of all it has now. */
    remainingBudget: number
  }>()
  const model = defineModel<FontSlot | null>({ required: true })

  const { t } = useI18n()

  const FALLBACK_KEYS = Object.keys(FALLBACK_STACKS) as FallbackKey[]

  type Mode = 'none' | FontSlot['source']
  const mode = ref<Mode>(model.value?.source ?? 'none')
  const curatedFamily = ref<LibraryFamily>(
    model.value?.source === 'curated' ? model.value.family : familiesFor(props.slotKey)[0]!,
  )
  const curatedWeights = ref<number[]>(
    model.value?.source === 'curated' ? [...model.value.weights] : [400],
  )
  const customFamily = ref(model.value?.source === 'custom' ? model.value.family : '')
  const customFiles = ref<Record<string, string>>(
    model.value?.source === 'custom' ? { ...model.value.files } : {},
  )
  // Always asked again: the moment of the tick is part of the proof for the files
  // that follow it, so a tick from an earlier visit cannot stand for them.
  const licenseAccepted = ref(false)
  const licenseAcceptedAt = ref<string | null>(null)
  watch(licenseAccepted, (accepted) => {
    licenseAcceptedAt.value = accepted ? new Date().toISOString() : null
  })
  const fallback1 = ref<FallbackKey>(model.value?.fallbacks[0] ?? usualFallback(props.slotKey))
  const fallback2 = ref<FallbackKey | ''>(model.value?.fallbacks[1] ?? '')
  const error = ref<string | null>(null)
  const uploading = ref(false)

  const availableWeights = computed<readonly number[]>(
    () => FONT_LIBRARY[curatedFamily.value].weights,
  )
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

  const weightChoices = computed(() =>
    FONT_WEIGHTS.map((w) => ({ value: String(w), label: t(`brandAssets.weight.${w}`) })),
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

  function reason(code: string | undefined): string {
    if (!code) return t('brandAssets.errNotStored')
    if (code === 'too_large') return t('brandAssets.errFontTooLarge')
    if (code.startsWith('licence_')) return t('brandAssets.errLicenceRequired')
    return t('brandAssets.errFontFormat')
  }

  async function send(file: File, weight: number) {
    const body = await toWoff2(file)
    return $fetch<{ file: string; weight: number }>(
      `/api/projects/${props.projectId}/assets/font`,
      {
        method: 'POST',
        body,
        query: {
          slot: props.slotKey,
          family: customFamily.value.trim(),
          weight,
          licenceVersion: FONT_LICENCE_VERSION,
          licenceAcceptedAt: licenseAcceptedAt.value,
        },
      },
    )
  }

  // A stored file has a name Studio made. The person knows the one they chose.
  const chosenNames = ref<Record<string, string>>({})
  const nameOf = (file: string) => chosenNames.value[file] ?? file

  async function uploadFonts(files: File[], tooLarge: string[]) {
    if (!customFamily.value.trim()) {
      error.value = t('brandAssets.errFamilyFirst')
      return
    }
    if (!licenseAcceptedAt.value) {
      error.value = t('brandAssets.errLicenceRequired')
      return
    }

    const problems = tooLarge.map((name) => `${name}: ${t('brandAssets.errFontTooLarge')}`)
    const usable = files.filter((file) => {
      const problem = !/\.(woff2|ttf|otf)$/i.test(file.name)
        ? 'errFontFormat'
        : readFontName(file.name).italic && 'errItalic'
      if (problem) problems.push(`${file.name}: ${t(`brandAssets.${problem}`)}`)
      return !problem
    })
    // A light file is 400 only when there is no regular one, so those that say a
    // weight Studio has choose first, and the others take no weight that is in use.
    const chosen = new Map<number, File>()
    const inOrder = usable
      .map((file) => ({ file, ...readFontName(file.name) }))
      .sort((a, b) => Number(b.exact) - Number(a.exact))
    for (const { file, weight, exact } of inOrder) {
      const stored = customFiles.value[weight]
      const same = chosen.get(weight)?.name ?? (stored && !exact ? nameOf(stored) : undefined)
      if (same) {
        const values = { weight: t(`brandAssets.weight.${weight}`), other: same }
        problems.push(`${file.name}: ${t('brandAssets.errSameWeight', values)}`)
      } else {
        chosen.set(weight, file)
      }
    }

    // A file for a weight the font has already takes its place.
    const added = [...chosen.keys()].filter((weight) => !customFiles.value[weight]).length
    if (added > props.remainingBudget) {
      error.value = t(
        'brandAssets.errTooMany',
        { count: props.remainingBudget },
        props.remainingBudget,
      )
      return
    }

    error.value = null
    uploading.value = true
    const stored: Record<string, string> = {}
    await Promise.all(
      [...chosen].map(async ([weight, file]) => {
        try {
          stored[weight] = (await send(file, weight)).file
          chosenNames.value[stored[weight]] = file.name
        } catch (err) {
          const code =
            err instanceof FontFileError
              ? err.code
              : (err as { data?: { data?: { code?: string } } }).data?.data?.code
          problems.push(`${file.name}: ${reason(code)}`)
        }
      }),
    )
    uploading.value = false
    error.value = problems.join(' ') || null
    // Another text may have taken the last places while the files were on their way.
    let room = props.remainingBudget
    for (const [weight, file] of Object.entries(stored)) {
      if (customFiles.value[weight] || room-- > 0) continue
      problems.push(`${nameOf(file)}: ${t('brandAssets.budgetFull')}`)
      error.value = problems.join(' ')
      Reflect.deleteProperty(stored, weight)
    }
    if (Object.keys(stored).length === 0) return
    // The same file again is one file, also when its weight was changed.
    const again = new Set(Object.values(stored))
    const kept = Object.entries(customFiles.value).filter(([, file]) => !again.has(file))
    customFiles.value = { ...Object.fromEntries(kept), ...stored }
    // The person may have chosen something else in the meantime.
    if (mode.value === 'custom') emitCustom()
  }

  /** Two files that got each other's weight are put right in one step. */
  const list = useTemplateRef<HTMLUListElement>('list')
  async function changeWeight(from: string, to: string) {
    const { [from]: file, [to]: other, ...rest } = customFiles.value
    if (!file || from === to) return
    customFiles.value = { ...rest, [to]: file, ...(other && { [from]: other }) }
    emitCustom()
    // The lines are in the order of the weights, and a line that moves loses focus.
    await nextTick()
    const row = Object.keys(customFiles.value).indexOf(to)
    list.value?.children[row]?.querySelector('select')?.focus()
  }

  function removeWeight(w: string) {
    customFiles.value = Object.fromEntries(
      Object.entries(customFiles.value).filter(([weight]) => weight !== w),
    )
    emitCustom()
  }

  function switchMode(next: Mode) {
    mode.value = next
    // What was chosen here before may not fit any more.
    const room = props.remainingBudget + (model.value?.weights.length ?? 0)
    curatedWeights.value = curatedWeights.value.slice(0, room)
    customFiles.value = Object.fromEntries(Object.entries(customFiles.value).slice(0, room))
    if (next === 'curated') emitCurated()
    else if (next === 'custom') emitCustom()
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
        { value: 'none', label: t('brandAssets.modeNone') },
        {
          value: 'curated',
          label: t('brandAssets.modeCurated'),
          disabled: budgetFull && !model,
        },
        { value: 'custom', label: t('brandAssets.modeCustom') },
      ]"
      @update:model-value="(v) => switchMode(v as Mode)"
    />

    <template v-if="mode === 'curated'">
      <GTSelect
        v-model="curatedFamily"
        block
        :label="t('brandAssets.familyLabel')"
        :options="familiesFor(slotKey).map((f) => ({ value: f, label: f }))"
      />
      <GTCheckboxGroup
        :model-value="curatedWeights.map(String)"
        :label="t('brandAssets.weightsLabel')"
        :help-text="budgetFull ? t('brandAssets.budgetFull') : t('brandAssets.weightsHint')"
        :options="weightOptions"
        @update:model-value="setWeights"
      />
    </template>

    <template v-else-if="mode === 'custom'">
      <GTInput v-model="customFamily" block :label="t('brandAssets.customFamilyLabel')" />
      <FontLicence v-model="licenseAccepted" />
      <template v-if="budgetFull">
        <!-- The field that says what went wrong is gone with the last free place. -->
        <p v-if="error" class="m-0" role="alert">{{ error }}</p>
        <p class="m-0">{{ t('brandAssets.budgetFull') }}</p>
      </template>
      <template v-else-if="licenseAccepted">
        <p v-if="uploading" class="m-0" role="status">{{ t('brandAssets.uploading') }}</p>
        <AssetUpload
          v-else
          multiple
          :label="t('brandAssets.fontFile')"
          accept=".woff2,.ttf,.otf,font/woff2,font/ttf,font/otf"
          :max-size="MAX_FONT_SOURCE_BYTES"
          :help="t('brandAssets.fontRules')"
          :error="error"
          @files="uploadFonts"
        />
      </template>
      <ul v-if="Object.keys(customFiles).length > 0" ref="list" class="brand-lines list-reset">
        <li v-for="(file, w) in customFiles" :key="file">
          <code class="text-sm">{{ nameOf(file) }}</code>
          <span class="flex flex-wrap items-center gap-2">
            <GTSelect
              size="sm"
              :model-value="String(w)"
              :aria-label="t('brandAssets.weightOf', { file: nameOf(file) })"
              :options="weightChoices"
              :disabled="uploading"
              @update:model-value="(to) => changeWeight(String(w), String(to))"
            />
            <GTButton
              variant="secondary"
              size="sm"
              :aria-label="t('brandAssets.removeWeight', { weight: t(`brandAssets.weight.${w}`) })"
              @click="removeWeight(String(w))"
            >
              {{ t('brandAssets.remove') }}
            </GTButton>
          </span>
        </li>
      </ul>
    </template>

    <GTDetails v-if="mode !== 'none'" :summary="t('brandAssets.fallbackTitle')" variant="subtle">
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
