<script setup lang="ts">
  import { tones } from '~~/utils/tones'

  // A brand's main colour drawn as a scale of tones that hang from the top edge.
  // Decoration: the name next to it says which brand it is.
  const props = defineProps<{ color: string | null }>()
  const bars = computed(() => tones(props.color))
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
    height: 5rem;
  }

  .tone-bars > i {
    flex: 1;
  }
</style>
