<script setup lang="ts">
  import { tones } from '~~/utils/tones'

  // A brand's main colour drawn as a scale of tones that hang from the top edge.
  // Decoration: the name next to it says which brand it is. The place that uses
  // it sets the height.
  const props = defineProps<{
    color: string | null
    /** Drawn on a field in the main colour, where its own bar would vanish. */
    onField?: boolean
  }>()
  const bars = computed(() =>
    tones(props.color).map((bar) =>
      props.onField && bar.height === 100 ? { ...bar, color: 'var(--field-ink)' } : bar,
    ),
  )
</script>

<template>
  <!-- Colour and height are the brand's own DATA, so they are bound, not themed. -->
  <span class="tone-bars" aria-hidden="true">
    <i
      v-for="(bar, i) in bars"
      :key="i"
      :style="{ background: bar.color, height: `${bar.height}%` }"
    />
  </span>
</template>

<style scoped>
  .tone-bars {
    display: flex;
    align-items: flex-start;
  }

  .tone-bars > i {
    flex: 1;
  }
</style>
