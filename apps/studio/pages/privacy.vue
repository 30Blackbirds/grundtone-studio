<script setup lang="ts">
  // Indholdet er [jura]s privatlivspolitik v1.0 (docs/legal/privatlivspolitik.
  // {da,en}.md, 849ca2f) — dansk version er den autoritative. Ændringer i
  // teksten skal gå GENNEM juras dokumenter først; denne side er kun rendering.
  definePageMeta({ layout: 'auth' })
  const { t } = useI18n()

  const sections21to26 = ['s21', 's22', 's23', 's24', 's25', 's26'] as const
  const retentionRows = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7'] as const
</script>

<template>
  <TextPage :title="t('privacy.title')" :lead="t('privacy.versionLine')">
    <h2>1. {{ t('privacy.s1h') }}</h2>
    <!-- Mail-adressen ligger i templaten, ikke i i18n-strengen: rå @ i en
         vue-i18n-message er linked-message-syntaks og knækker builden (code 10). -->
    <p>
      {{ t('privacy.s1controller') }}
      {{ t('privacy.s1contactLabel') }}
      <a href="mailto:privacy@30blackbirds.com">privacy@30blackbirds.com</a>.
    </p>
    <p class="text-tertiary text-sm">{{ t('privacy.s1dpoNote') }}</p>

    <h2>2. {{ t('privacy.s2h') }}</h2>
    <section v-for="s in sections21to26" :key="s">
      <h3>{{ t(`privacy.${s}h`) }}</h3>
      <ul>
        <li>{{ t(`privacy.${s}data`) }}</li>
        <li>{{ t(`privacy.${s}purpose`) }}</li>
        <li>{{ t(`privacy.${s}basis`) }}</li>
      </ul>
    </section>
    <p>{{ t('privacy.s2noTracking') }}</p>

    <h2>3. {{ t('privacy.s3h') }}</h2>
    <p>{{ t('privacy.s3p') }}</p>

    <h2>4. {{ t('privacy.s4h') }}</h2>
    <ul>
      <li>{{ t('privacy.s4controller') }}</li>
      <li>{{ t('privacy.s4processor') }}</li>
    </ul>

    <h2>5. {{ t('privacy.s5h') }}</h2>
    <p>{{ t('privacy.s5p') }}</p>

    <h2>6. {{ t('privacy.s6h') }}</h2>
    <p class="text-tertiary text-sm">{{ t('privacy.s6intro') }}</p>
    <LegalProcessorsTable />
    <p class="text-tertiary text-sm">{{ t('privacy.s6vimeoNote') }}</p>
    <p>
      {{ t('privacy.s6currentList') }}
      <NuxtLink to="/sub-processors">{{ t('privacy.subProcessorsLink') }}</NuxtLink>.
    </p>

    <h2>7. {{ t('privacy.s7h') }}</h2>
    <GTTable
      :caption="t('privacy.s7h')"
      :columns="[
        { key: 'category', label: t('privacy.s7colCategory') },
        { key: 'retention', label: t('privacy.s7colRetention') },
      ]"
      :rows="
        retentionRows.map((r) => ({
          category: t(`privacy.s7${r}cat`),
          retention: t(`privacy.s7${r}val`),
        }))
      "
      responsive
    />

    <h2>8. {{ t('privacy.s8h') }}</h2>
    <p>{{ t('privacy.s8rights') }}</p>
    <p>
      {{ t('privacy.s8selfService') }}
      <a href="mailto:privacy@30blackbirds.com">privacy@30blackbirds.com</a>.
      {{ t('privacy.s8responseTime') }}
    </p>
    <p>{{ t('privacy.s8noAutomated') }}</p>

    <h2>9. {{ t('privacy.s9h') }}</h2>
    <p>{{ t('privacy.s9p') }}</p>

    <h2>10. {{ t('privacy.s10h') }}</h2>
    <p>{{ t('privacy.s10p') }}</p>
  </TextPage>
</template>
