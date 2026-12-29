<script setup lang="ts">
  import type { ColorSlot } from '~~/server/lib/tokens'
  import type { SlotContrast } from '~~/utils/contrast-pairs'

  // One colour of the theme: its name, where the value comes from, and whether
  // text can be read with it. Without `canEdit` it is a value, not a field.
  const props = defineProps<{
    slotName: ColorSlot
    value: string
    source: 'set' | 'light' | 'default'
    mode: 'base' | 'dark'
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
            :aria-label="t(mode === 'dark' ? 'tokens.useLight' : 'tokens.useDefault', { name })"
            @click="emit('reset')"
          >
            {{ t(mode === 'dark' ? 'tokens.useLightShort' : 'tokens.useDefaultShort') }}
          </GTButton>
        </span>
      </template>
      <p v-if="contrastText" class="color-row__contrast" :data-poor="contrast?.poor">
        {{ contrastText }}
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
