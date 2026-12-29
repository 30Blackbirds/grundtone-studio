<script setup lang="ts">
  // The address of a brand before each part had its own. Old bookmarks use it.
  definePageMeta({
    redirect: (to) => ({
      path: `${to.path.replace(/\/$/, '')}/theme`,
      query: to.query,
      hash: to.hash,
    }),
  })
</script>

<template>
  <div />
</template>
