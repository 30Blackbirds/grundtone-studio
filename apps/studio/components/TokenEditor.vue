<script setup lang="ts">
  import type { ColorSlot, Tokens } from '~~/server/lib/tokens'
  import { PICTURES } from '~~/utils/brand-files'
  import { COLOR_SLOT_GROUPS, MAIN_COLORS } from '~~/utils/color-slot-groups'
  import {
    MODES,
    poorPairs,
    resolvedColors,
    slotContrast,
    type Mode,
  } from '~~/utils/contrast-pairs'
  import { isCssLength } from '~~/utils/css-values'
  import { FONT_SLOTS, SLOT_FAMILY, type FontSlotKey } from '@grundtone-studio/brand-fonts'
  import { describeTheme, setHandSet, type StoredTheme } from '~~/utils/theme-source'

  // Everything that can be changed in a theme, one part at a time. A person who
  // may only look gets the same values without fields.
  // `showColor`: a colour to go to at once, for example one that is hard to read.
  const props = defineProps<{
    projectId: string
    brandName: string
    canEdit: boolean
    showColor?: ColorSlot
  }>()
  const theme = defineModel<StoredTheme>({ required: true })
  // Everything but the colours: they follow the brand colours, so they are changed
  // through setLayer.
  const tokens = computed({
    get: () => theme.value.tokens,
    set: (value: Tokens) => (theme.value = { ...theme.value, tokens: value }),
  })
  const mode = defineModel<Mode>('mode', { default: 'base' })
  const { t } = useI18n()

  const modeName = (m: Mode) => t(m === 'dark' ? 'tokens.modeDark' : 'tokens.modeBase')
  const PARTS = ['colors', 'logo', 'fonts', 'shape'] as const
  const part = ref<(typeof PARTS)[number]>('colors')

  type Colors = NonNullable<Tokens['colors']>
  const themeMode = computed(() => (mode.value === 'dark' ? 'dark' : 'light'))
  /** The colours set by hand in the mode on screen. */
  const layer = computed<Colors>(() => describeTheme(theme.value).overrides[themeMode.value])
  const layerCount = computed(() => Object.keys(layer.value).length)
  const resolved = computed(() => resolvedColors(tokens.value, mode.value))
  const poor = computed(() => poorPairs(tokens.value))
  const colorCount = COLOR_SLOT_GROUPS.reduce((n, g) => n + g.slots.length, 0)

  function setLayer(colors: Colors) {
    theme.value = setHandSet(theme.value, themeMode.value, colors)
  }
  function resetColor(slot: ColorSlot) {
    // The key goes away. An empty text is not a colour, and the server says no to it.
    setLayer(Object.fromEntries(Object.entries(layer.value).filter(([k]) => k !== slot)) as Colors)
  }

  /** Where the colour on screen comes from. */
  function source(slot: ColorSlot): 'set' | 'generated' | 'light' | 'default' {
    if (layer.value[slot]) return 'set'
    if (theme.value.source) return 'generated'
    return mode.value === 'dark' && tokens.value.colors?.[slot] ? 'light' : 'default'
  }
  const fallback = computed<'generated' | 'light' | 'default'>(() => {
    if (theme.value.source) return 'generated'
    return mode.value === 'dark' ? 'light' : 'default'
  })
  const rowOf = (slot: ColorSlot) => ({
    slotName: slot,
    value: layer.value[slot] ?? resolved.value[slot],
    source: source(slot),
    fallback: fallback.value,
    contrast: slotContrast(resolved.value, slot),
  })

  const colorName = (slot: ColorSlot) => t(`tokens.color.${slot}`).toLowerCase()
  // Both modes, so a warning in the one not on screen is seen too.
  const poorText = computed(() => {
    const count = poor.value.length
    if (!count) return t('contrast.none')
    const pairs = MODES.map((m) => ({
      mode: modeName(m),
      pairs: poor.value
        .filter((p) => p.mode === m)
        .map((p) => t('contrast.pair', { fg: colorName(p.fg), bg: colorName(p.bg) }))
        .join('; '),
    }))
      .filter((m) => m.pairs)
      .map((m) => t('contrast.inMode', m))
      .join(' ')
    return t('contrast.summary', { count, pairs }, count)
  })

  // An older brand keeps its colours until somebody chooses this.
  const making = ref(false)
  const askClearDark = ref(false)
  const makeButton = useTemplateRef<HTMLElement>('makeButton')
  const colorsHeading = useTemplateRef<HTMLElement>('colorsHeading')
  // What had the focus goes away, so it is moved to where the person now is.
  async function stopMaking(made?: StoredTheme) {
    if (made) theme.value = made
    making.value = false
    await nextTick()
    if (made) colorsHeading.value?.focus()
    else makeButton.value?.querySelector('button')?.focus()
  }

  const root = useTemplateRef<HTMLElement>('root')
  onMounted(async () => {
    if (!props.showColor) return
    await nextTick()
    const row = root.value?.querySelector<HTMLElement>(`[data-slot='${props.showColor}']`)
    const closed = row?.closest('details')
    if (closed) closed.open = true
    const field = row?.querySelector<HTMLElement>('input:not([type="color"])')
    field?.focus({ preventScroll: true })
    row?.scrollIntoView({ block: 'center' })
  })

  // The placeholders are what the design system uses when the field is empty.
  const LENGTHS = {
    radius: { sm: '0.25rem', md: '0.5rem', lg: '0.75rem', xl: '1rem' },
    spacing: { sm: '0.5rem', md: '1rem', lg: '1.5rem' },
  } as const
  type LengthKind = keyof typeof LENGTHS
  const lengths = (kind: LengthKind) =>
    Object.entries(LENGTHS[kind]).map(([size, placeholder]) => ({
      size,
      placeholder,
      value: (tokens.value[kind] as Record<string, string> | undefined)?.[size],
    }))
  function setIn<K extends LengthKind>(kind: K, size: string, value: string) {
    const rest = Object.fromEntries(
      Object.entries(tokens.value[kind] ?? {}).filter(([k]) => k !== size),
    )
    tokens.value = { ...tokens.value, [kind]: value ? { ...rest, [size]: value } : rest }
  }
  const lengthError = (value: string | undefined) =>
    value && !isCssLength(value) ? t('validation.cssLength') : undefined

  type FontRole = (typeof SLOT_FAMILY)[FontSlotKey]
  const families = computed(() => tokens.value.typography?.fontFamily ?? {})
  function setFamily(role: FontRole, value: string) {
    const { [role]: _old, ...rest } = families.value
    tokens.value = {
      ...tokens.value,
      typography: {
        ...tokens.value.typography,
        fontFamily: value ? { ...rest, [role]: value } : rest,
      },
    }
  }
  /** A font chosen from the library or uploaded wins over a family that is written. */
  const fontOf = (slot: FontSlotKey) =>
    tokens.value.typography?.slots?.[slot]?.family ??
    families.value[SLOT_FAMILY[slot]] ??
    t('tokens.source.default')
</script>

<template>
  <div ref="root" class="flex flex-col gap-6">
    <GTAlert v-if="!canEdit" variant="info" :heading="t('tokens.viewOnly')">
      {{ t('tokens.viewOnlyBody') }}
    </GTAlert>

    <div class="theme-parts" role="group" :aria-label="t('tokens.partsLabel')">
      <button
        v-for="p in PARTS"
        :key="p"
        type="button"
        :aria-pressed="part === p"
        @click="part = p"
      >
        {{ t(`tokens.part.${p}`) }}
      </button>
    </div>

    <div class="flex flex-wrap items-center gap-2" role="group" :aria-label="t('tokens.modeLabel')">
      <GTButton
        v-for="m in MODES"
        :key="m"
        size="sm"
        :variant="mode === m ? 'primary' : 'secondary'"
        :aria-pressed="mode === m"
        @click="mode = m"
      >
        {{ modeName(m) }}
      </GTButton>
    </div>

    <MakeTheme
      v-if="part === 'colors' && making"
      :theme="theme"
      :mode="mode"
      @accept="stopMaking"
      @cancel="stopMaking()"
    />
    <section v-else-if="part === 'colors'" class="flex flex-col gap-4">
      <h2 ref="colorsHeading" class="visually-hidden" tabindex="-1">
        {{ t('tokens.part.colors') }}
      </h2>
      <BrandColors v-if="theme.source" v-model="theme" :can-edit="canEdit" />
      <div v-else-if="canEdit" ref="makeButton">
        <GTAlert variant="info" :heading="t('makeTheme.note')">
          <p class="mt-0 mb-3">{{ t('makeTheme.noteBody') }}</p>
          <GTButton size="sm" variant="secondary" @click="making = true">
            {{ t('makeTheme.action') }}
          </GTButton>
        </GTAlert>
      </div>

      <h3 v-if="theme.source" class="text-lg m-0">{{ t('tokens.used') }}</h3>
      <p v-if="mode === 'dark'" class="text-secondary text-sm m-0">
        {{ t(theme.source ? 'tokens.darkGeneratedHint' : 'tokens.darkHint') }}
      </p>
      <p class="theme-notice" :data-poor="poor.length > 0" role="status">{{ poorText }}</p>

      <ul class="list-reset">
        <TokenColorRow
          v-for="slot in MAIN_COLORS"
          :key="slot"
          v-bind="rowOf(slot)"
          :data-slot="slot"
          :can-edit="canEdit"
          @change="(v) => setLayer({ ...layer, [slot]: v })"
          @reset="resetColor(slot)"
        />
      </ul>

      <GTDetails :summary="t('tokens.all', { count: colorCount, set: layerCount })">
        <div v-for="group in COLOR_SLOT_GROUPS" :key="group.key" class="mb-6">
          <h3 class="text-base mt-0 mb-1">{{ t(`tokens.group.${group.key}`) }}</h3>
          <ul class="list-reset">
            <TokenColorRow
              v-for="slot in group.slots"
              :key="slot"
              v-bind="rowOf(slot)"
              :data-slot="slot"
              :can-edit="canEdit"
              @change="(v) => setLayer({ ...layer, [slot]: v })"
              @reset="resetColor(slot)"
            />
          </ul>
        </div>
      </GTDetails>

      <div v-if="canEdit && mode === 'dark' && layerCount">
        <GTButton variant="outlined" size="sm" @click="askClearDark = true">
          {{ t(`tokens.clearDark.${theme.source ? 'generated' : 'light'}`) }}
        </GTButton>
        <GTConfirmDialog
          :open="askClearDark"
          :title="t(`tokens.clearDark.${theme.source ? 'generated' : 'light'}`)"
          :message="t('tokens.clearDark.body', { count: layerCount }, layerCount)"
          :confirm-label="t('tokens.clearDark.confirm')"
          :cancel-label="t('app.cancel')"
          :close-label="t('app.close')"
          @confirm="(setLayer({}), (askClearDark = false))"
          @update:open="askClearDark = $event"
        />
      </div>
    </section>

    <template v-if="canEdit">
      <!-- Hidden, not removed: a font that is half chosen is still there when the
           person comes back to it. -->
      <BrandAssetsSection
        v-show="part === 'logo' || part === 'fonts'"
        v-model="tokens"
        :project-id="projectId"
        :brand-name="brandName"
        :part="part === 'logo' ? 'logo' : 'fonts'"
      />
      <section v-if="part === 'fonts'" class="flex flex-col gap-4">
        <div>
          <h2 class="text-lg mt-0 mb-1">{{ t('tokens.families') }}</h2>
          <p class="text-secondary text-sm m-0">{{ t('tokens.familiesHint') }}</p>
        </div>
        <GTInput
          v-for="role in SLOT_FAMILY"
          :key="role"
          block
          :model-value="families[role]"
          :label="t(`tokens.font.${role}`)"
          placeholder="Inter, system-ui, sans-serif"
          @update:model-value="(v) => setFamily(role, String(v))"
        />
      </section>

      <template v-if="part === 'shape'">
        <section v-for="kind in ['radius', 'spacing'] as const" :key="kind">
          <h2 class="text-lg mt-0 mb-1">{{ t(`tokens.${kind}`) }}</h2>
          <p class="text-secondary text-sm mt-0 mb-3">{{ t(`tokens.${kind}Hint`) }}</p>
          <div class="theme-lengths">
            <GTInput
              v-for="l in lengths(kind)"
              :key="l.size"
              block
              :model-value="l.value"
              :label="t(`tokens.size.${l.size}`)"
              :placeholder="l.placeholder"
              :error-text="lengthError(l.value)"
              @update:model-value="(v) => setIn(kind, l.size, String(v))"
            />
          </div>
        </section>
      </template>
    </template>

    <GTSummaryList v-else-if="part !== 'colors'" :title="t(`tokens.part.${part}`)">
      <template v-if="part === 'logo'">
        <GTSummaryItem
          v-for="kind in PICTURES"
          :key="kind"
          :label="t(`brandAssets.picture.${kind}.title`)"
        >
          {{ tokens.assets?.[kind]?.file ?? t('tokens.noPicture') }}
        </GTSummaryItem>
      </template>
      <template v-else-if="part === 'fonts'">
        <GTSummaryItem
          v-for="slot in FONT_SLOTS"
          :key="slot"
          :label="t(`brandAssets.slot.${slot}.title`)"
        >
          {{ fontOf(slot) }}
        </GTSummaryItem>
      </template>
      <template v-for="kind in ['radius', 'spacing'] as const" v-else :key="kind">
        <GTSummaryItem
          v-for="l in lengths(kind)"
          :key="l.size"
          :label="`${t(`tokens.${kind}`)}, ${t(`tokens.size.${l.size}`).toLowerCase()}`"
        >
          {{ l.value ?? l.placeholder }}
        </GTSummaryItem>
      </template>
    </GTSummaryList>
  </div>
</template>

<style scoped>
  /* Parts of one page, not pages: the design system's tabs would hide the preview
     inside a panel. */
  .theme-parts {
    display: flex;
    flex-wrap: wrap;
    gap: 0 1.5rem;
    border-bottom: 1px solid var(--color-border-strong);
  }

  .theme-parts button {
    margin-bottom: -1px;
    padding: 0.5rem 0;
    border: 0;
    border-bottom: 5px solid transparent;
    background: none;
    color: var(--color-text-secondary);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }

  .theme-parts button:hover {
    color: var(--color-text);
  }

  .theme-parts button[aria-pressed='true'] {
    border-color: var(--color-text);
    color: var(--color-text);
  }

  .theme-notice {
    margin: 0;
    font-size: var(--font-size-sm);
  }

  .theme-notice[data-poor='true'] {
    padding: 0.75rem 1rem;
    border: 1px solid var(--color-warning);
    border-left-width: 6px;
    border-radius: var(--radius-md);
    background: var(--color-surface-raised);
  }

  .theme-lengths {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(8rem, 1fr));
    gap: 1rem;
  }
</style>
