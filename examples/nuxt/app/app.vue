<script setup lang="ts">
  const { grundtoneApiKey } = useRuntimeConfig().public

  useHead({
    link: [
      {
        rel: 'stylesheet',
        href: `https://studio.example/k/${encodeURIComponent(grundtoneApiKey)}/tokens.css`,
      },
    ],
  })
</script>

<template>
  <h1>Nuxt</h1>
  <button>Buy</button>
</template>
