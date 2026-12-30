<script setup lang="ts">
  defineProps<{ title: string; subtitle?: string }>()
</script>

<template>
  <header class="flex flex-col gap-3">
    <!-- The step's name is the page's title: there is one thing to do at a time. -->
    <h1 class="auth-card__title">{{ title }}</h1>
    <p v-if="subtitle" class="m-0">{{ subtitle }}</p>
  </header>
</template>
