<script setup lang="ts">
  import { isCssColor, isHexColor, toHex } from '~~/utils/css-values'

  // A picker and a code that follow each other. The design system has no colour
  // input. Text that is not a colour stays here with an error and never reaches
  // the draft, so saving cannot fail because of it.
  // `brand`: one of the colours a theme is made from. It is larger, and hex only.
  const props = defineProps<{ label: string; brand?: boolean }>()
  const model = defineModel<string>()
  const { t } = useI18n()

  const text = ref(model.value ?? '')
  watch(model, (value) => {
    // The person's own spelling stays while it means the same.
    if (value !== text.value.trim()) text.value = value ?? ''
  })

  // The pattern takes any word, so the browser has the last say: "re" is on its
  // way to "red" and is not a colour yet.
  function isColor(value: string): boolean {
    if (props.brand) return isHexColor(value)
    if (!isCssColor(value)) return false
    return typeof CSS === 'undefined' || !CSS.supports || CSS.supports('color', value)
  }

  const errorText = computed(() => {
    const value = text.value.trim()
    return value && !isColor(value)
      ? t(props.brand ? 'validation.hexColor' : 'validation.cssColor')
      : undefined
  })

  function write(value: string) {
    text.value = value
    const color = value.trim()
    if (color !== model.value && isColor(color)) model.value = color
  }
  // Empty is a pause between two colours, not a choice. "Use default" is the choice.
  function leave() {
    if (!text.value.trim()) text.value = model.value ?? ''
  }

  // The native picker knows #rrggbb only, so transparency is left out where it
  // starts. The swatch itself is painted with the real value.
  const picker = computed(() => toHex(model.value ?? '') ?? '#000000')
</script>

<template>
  <div class="color-field" :class="{ 'color-field--brand': brand }">
    <!-- The brand's own colour is DATA, so it is bound, not themed. -->
    <input
      type="color"
      class="color-field__picker"
      :style="{ backgroundColor: model }"
      :value="picker"
      :aria-label="t('tokens.pick', { name: props.label })"
      @input="(e) => write((e.target as HTMLInputElement).value)"
    />
    <div class="color-field__name">
      <strong>{{ label }}</strong>
      <slot name="source" />
    </div>
    <GTInput
      class="color-field__code"
      size="sm"
      :model-value="text"
      :label="t('tokens.code', { name: props.label })"
      :error-text="errorText"
      @update:model-value="(v) => write(String(v))"
      @blur="leave"
    />
    <div v-if="$slots.default" class="color-field__note"><slot /></div>
  </div>
</template>

<style scoped>
  .color-field {
    display: grid;
    grid-template-columns: 2.5rem minmax(0, 1fr) 9.5rem;
    align-items: center;
    gap: 0.25rem 0.75rem;
  }

  .color-field__picker {
    width: 2.5rem;
    height: 2.5rem;
    padding: 0;
    border: 1px solid var(--color-border-medium);
    border-radius: var(--radius-md);
    cursor: pointer;
  }

  /* The input's own background shows the colour, with its transparency. */
  .color-field__picker::-webkit-color-swatch {
    opacity: 0;
  }

  .color-field__picker::-moz-color-swatch {
    opacity: 0;
  }

  .color-field__name {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    font-size: var(--font-size-sm);
  }

  /* The name stands to the left already. The input takes no aria-label, so its
     own label is kept for screen readers. */
  .color-field__code :deep(.gt-input-label) {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .color-field__note {
    grid-column: 2 / -1;
  }

  .color-field--brand {
    grid-template-columns: minmax(0, 1fr);
    gap: 0.5rem;
    align-content: start;
  }

  .color-field--brand .color-field__picker {
    width: 100%;
    height: 6rem;
  }

  .color-field--brand .color-field__note {
    grid-column: 1;
  }

  @media (width <= 420px) {
    .color-field:not(.color-field--brand) {
      grid-template-columns: 2.5rem minmax(0, 1fr);
    }

    .color-field:not(.color-field--brand) .color-field__code {
      grid-column: 2;
    }
  }
</style>
