<script setup lang="ts">
  import type { Seeds } from '@grundtone-studio/palette'
  import { isHexColor, toHex } from '~~/utils/css-values'
  import { setSeeds, type StoredTheme } from '~~/utils/theme-source'

  // The one to three colours a whole theme is made from.
  withDefaults(defineProps<{ canEdit?: boolean }>(), { canEdit: true })
  const theme = defineModel<StoredTheme>({ required: true })
  const { t } = useI18n()
  const titleId = useId()

  type SeedName = keyof Seeds
  // Where the choice starts when a colour is added. The person then picks their own.
  const OPTIONAL = { secondary: '#1d6a72', neutral: '#6b6f76' } as const
  const OPTIONAL_NAMES = ['secondary', 'neutral'] as const
  const ADD = { secondary: 'brandColors.addSecondary', neutral: 'brandColors.addNeutral' } as const

  const seeds = computed(() => theme.value.source?.seeds ?? { primary: '' })
  const chosen = computed(() =>
    (['primary', ...OPTIONAL_NAMES] as const).flatMap((name) => {
      const value = seeds.value[name]
      return value === undefined ? [] : [{ name, value, optional: name !== 'primary' }]
    }),
  )

  const root = useTemplateRef<HTMLElement>('root')
  // The button that was pressed goes away, so the focus follows what replaced it.
  async function focus(selector: string) {
    await nextTick()
    root.value?.querySelector<HTMLElement>(selector)?.focus()
  }
  function change(name: SeedName, value: string | undefined) {
    if (value && isHexColor(value)) {
      theme.value = setSeeds(theme.value, { ...seeds.value, [name]: value })
    }
  }
  function add(name: keyof typeof OPTIONAL) {
    change(name, OPTIONAL[name])
    void focus(`[data-seed=${name}] input`)
  }
  function remove(name: SeedName) {
    const { [name]: _gone, ...rest } = seeds.value
    theme.value = setSeeds(theme.value, rest as Seeds)
    void focus(`[data-add=${name}]`)
  }

  /** The colour in use, when it had to be another than the one that was chosen. */
  function moved(mode: 'light' | 'dark') {
    if (theme.value.source?.overrides[mode].primary) return null
    const { tokens } = theme.value
    const used = (mode === 'dark' ? tokens.dark?.colors : tokens.colors)?.primary
    return used && used !== toHex(seeds.value.primary) ? used : null
  }
</script>

<template>
  <section ref="root" class="flex flex-col gap-3" :aria-labelledby="titleId">
    <div>
      <h3 :id="titleId" class="text-lg mt-0 mb-1">{{ t('brandColors.title') }}</h3>
      <p class="text-secondary text-sm m-0">{{ t('brandColors.hint') }}</p>
    </div>

    <div class="brand-colors">
      <div v-for="c in chosen" :key="c.name" :data-seed="c.name">
        <TokenColorField
          v-if="canEdit"
          brand
          :label="t(`brandColors.${c.name}`)"
          :model-value="c.value"
          @update:model-value="(v) => change(c.name, v)"
        >
          <GTButton
            v-if="c.optional"
            variant="link"
            size="sm"
            :aria-label="
              t('brandColors.removeName', { name: t(`brandColors.${c.name}`).toLowerCase() })
            "
            @click="remove(c.name)"
          >
            {{ t('brandColors.remove') }}
          </GTButton>
        </TokenColorField>
        <div v-else class="flex flex-col gap-1 text-sm">
          <!-- The brand's own colour is DATA, so it is bound, not themed. -->
          <span
            class="brand-colors__swatch"
            :style="{ backgroundColor: c.value }"
            aria-hidden="true"
          />
          <strong>{{ t(`brandColors.${c.name}`) }}</strong>
          <code>{{ c.value }}</code>
        </div>
      </div>
      <template v-if="canEdit">
        <button
          v-for="name in OPTIONAL_NAMES.filter((n) => seeds[n] === undefined)"
          :key="name"
          type="button"
          class="brand-colors__add"
          :data-add="name"
          @click="add(name)"
        >
          {{ t(ADD[name]) }}
        </button>
      </template>
    </div>

    <div role="status" class="text-sm flex flex-col gap-1">
      <p v-if="moved('light')" class="m-0">
        {{ t('brandColors.moved', { color: moved('light'), seed: seeds.primary }) }}
      </p>
      <p v-if="moved('dark')" class="m-0 text-secondary">
        {{ t('brandColors.movedDark', { color: moved('dark') }) }}
      </p>
    </div>
  </section>
</template>

<style scoped>
  .brand-colors {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(8.5rem, 1fr));
    gap: 1rem;
  }

  .brand-colors__swatch {
    height: 6rem;
    border: 1px solid var(--color-border-medium);
    border-radius: var(--radius-md);
  }

  /* An empty place for a colour, as large as the ones beside it. The design system
     has no button of that kind. */
  .brand-colors__add {
    height: 6rem;
    padding: 0.75rem;
    border: 2px dashed var(--color-border-medium);
    border-radius: var(--radius-md);
    background: none;
    color: inherit;
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: 600;
    cursor: pointer;
  }

  .brand-colors__add:hover {
    border-color: var(--color-text);
    background: var(--color-surface);
  }
</style>
