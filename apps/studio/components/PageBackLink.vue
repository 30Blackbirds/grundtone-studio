<script setup lang="ts">
  defineProps<{ to: string; label: string }>()
</script>

<template>
  <!-- GTBackLink takes an address only; NuxtLink adds navigation without a page
       load, and leaves cmd-click and middle-click to the browser. -->
  <NuxtLink v-slot="{ href, navigate }" :to="to" custom>
    <GTBackLink :href="href ?? to" :label="label" @click="navigate" />
  </NuxtLink>
</template>
