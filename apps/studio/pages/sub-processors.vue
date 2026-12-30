<script setup lang="ts">
  // Listen er [jura]s privatlivspolitik §6 / DPA Bilag C (infra-verificeret,
  // 849ca2f) — samme delte tabel-komponent som /privacy §6, så de to flader
  // aldrig drifter. GitHub er bevidst UDE (bærer ingen kundedata, jura-
  // verificeret 2026-08-02). Rækkerne er et layer-register (app.config.ts):
  // en deployment med betaling tilføjer selv sin betalingsformidler.
  definePageMeta({ layout: 'auth' })
  const { t } = useI18n()
</script>

<template>
  <TextPage :title="t('subProcessors.title')" :lead="t('subProcessors.updated')">
    <p>{{ t('subProcessors.intro') }}</p>

    <LegalProcessorsTable />

    <p class="text-tertiary text-sm">{{ t('subProcessors.sentrySubNote') }}</p>
    <p class="text-tertiary text-sm">{{ t('subProcessors.notification') }}</p>
    <p>
      <NuxtLink to="/privacy">{{ t('subProcessors.backToPrivacy') }}</NuxtLink>
    </p>
  </TextPage>
</template>
