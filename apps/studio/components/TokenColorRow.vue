<script setup lang="ts">
  import type { ColorSlot } from '~~/server/lib/tokens'
  import type { SlotContrast } from '~~/utils/contrast-pairs'

  type ColorSource = 'set' | 'generated' | 'light' | 'default'

  // One colour of the theme: its name, where the value comes from, and whether
  // text can be read with it. Without `canEdit` it is a value, not a field.
  const props = defineProps<{
    slotName: ColorSlot
    value: string
    source: ColorSource
    /** What the colour becomes when it is no longer set by hand. */
    fallback: Exclude<ColorSource, 'set'>
    contrast: SlotContrast | null
    canEdit: boolean
  }>()
  const emit = defineEmits<{ change: [value: string]; reset: [] }>()
  const { t } = useI18n()

  const colorName = (slot: ColorSlot) => t(`tokens.color.${slot}`)
  const name = computed(() => colorName(props.slotName))

  const contrastText = computed(() => {
    const c = props.contrast
    if (!c) return null
    const other = colorName(c.other).toLowerCase()
    if (!c.result) return t('contrast.unknown', { other })
    // Rounded down: 4.46 must not read as the 4.5 it does not reach.
    const ratio = (Math.floor(c.result.ratio * 10) / 10).toFixed(1)
    if (c.poor) return t('contrast.poor', { ratio, other, needs: c.needs })
    return t(c.result.level === 'AAA' ? 'contrast.great' : 'contrast.good', { ratio, other })
  })
</script>

<template>
  <li class="color-row">
    <TokenColorField
      v-if="canEdit"
      :label="name"
      :model-value="value"
      @update:model-value="(v) => v && emit('change', v)"
    >
      <template #source>
        <span class="color-row__source">
          {{ t(`tokens.source.${source}`) }}
          <GTButton
            v-if="source === 'set'"
            variant="link"
            size="sm"
            :aria-label="t(`tokens.use.${fallback}`, { name })"
            @click="emit('reset')"
          >
            {{ t(`tokens.useShort.${fallback}`) }}
          </GTButton>
        </span>
      </template>
      <p v-if="contrastText" class="color-row__contrast" :data-poor="contrast?.poor">
        {{ contrastText }}
        <GTButton
          v-if="contrast?.fix"
          variant="outlined"
          size="sm"
          :aria-label="t('contrast.useFixFor', { name, color: contrast.fix })"
          @click="emit('change', contrast.fix)"
        >
          <!-- The brand's own colour is DATA, so it is bound, not themed. -->
          <span
            class="color-row__chip"
            :style="{ backgroundColor: contrast.fix }"
            aria-hidden="true"
          />
          {{ t('contrast.useFix', { color: contrast.fix }) }}
        </GTButton>
        <template v-else-if="contrast?.poor">
          {{ t('contrast.changeOther', { other: colorName(contrast.other).toLowerCase() }) }}
        </template>
      </p>
    </TokenColorField>

    <div v-else class="color-row__view">
      <!-- The brand's own colour is DATA, so it is bound, not themed. -->
      <span class="color-row__swatch" :style="{ backgroundColor: value }" aria-hidden="true" />
      <div class="flex-1 min-w-0">
        <strong class="text-sm">{{ name }}</strong>
        <p v-if="contrastText" class="color-row__contrast" :data-poor="contrast?.poor">
          {{ contrastText }}
        </p>
      </div>
      <code>{{ value }}</code>
    </div>
  </li>
</template>

<style scoped>
  .color-row {
    padding-block: 0.625rem;
    border-bottom: 1px solid var(--color-border-light);
  }

  .color-row__view {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    overflow-wrap: anywhere;
  }

  .color-row__swatch {
    flex: none;
    width: 2.5rem;
    height: 2.5rem;
    border: 1px solid var(--color-border-medium);
    border-radius: var(--radius-md);
  }

  .color-row__chip {
    width: 1rem;
    height: 1rem;
    margin-right: 0.5rem;
    border: 1px solid var(--color-border-medium);
    border-radius: 4px;
  }

  .color-row__contrast :deep(.gt-button) {
    margin-left: 0.5rem;
  }

  .color-row__source,
  .color-row__contrast {
    margin: 0;
    color: var(--color-text-secondary);
    font-size: var(--font-size-sm);
  }

  /* Weight and a bar, so it does not rest on colour alone. */
  .color-row__contrast[data-poor='true'] {
    padding-left: 0.5rem;
    border-left: 4px solid var(--color-warning);
    color: var(--color-text);
    font-weight: 600;
  }
</style>
