<script setup lang="ts">
  // Databehandler-listen fra [jura]s privatlivspolitik §6 (docs/legal/
  // privatlivspolitik.{da,en}.md, infra-verificeret). Deles mellem /privacy
  // og /sub-processors så de to flader aldrig kan drifte fra hinanden —
  // juras prod-fund 2026-08-03 var netop to modstridende lister.
  // The list itself is a layer registry (app.config.ts, lib/extensions.ts), so
  // a deployment lists the processors it actually uses.
  import { legalProcessorKeys } from '~~/lib/extensions'

  const { t } = useI18n()
  const vendors = computed(() => legalProcessorKeys(useAppConfig().studio.legalProcessors))
  const columns = computed(() => [
    { key: 'name', label: t('processors.colVendor') },
    { key: 'service', label: t('processors.colService') },
    { key: 'established', label: t('processors.colEstablished') },
    { key: 'location', label: t('processors.colLocation') },
    { key: 'transfer', label: t('processors.colTransfer') },
  ])
  const rows = computed(() =>
    vendors.value.map((v) =>
      Object.fromEntries(columns.value.map(({ key }) => [key, t(`processors.rows.${v}.${key}`)])),
    ),
  )
</script>

<template>
  <GTTable
    :caption="t('subProcessors.title')"
    :columns="columns"
    :rows="rows"
    responsive
    stack-below="lg"
  />
</template>
