<script setup lang="ts">
  // Informations-side om databehandleraftalen. Indholdet spejler [jura]s
  // dpa-skabelon.md (849ca2f) — men skabelonen er selv markeret UDKAST med
  // krav om ekstern advokat-review før underskrift, så siden PUBLICERER IKKE
  // kontraktteksten; den beskriver rammen faktuelt korrekt og henviser til
  // privacy@30blackbirds.com. Fuld tekst-publicering afventer juras/advokatens go.
  definePageMeta({ layout: 'auth' })
  const { t } = useI18n()
</script>

<template>
  <TextPage :title="t('dpa.title')" :lead="t('dpa.updated')">
    <GTAlert variant="info" :heading="t('dpa.intakeHeading')">
      {{ t('dpa.intakeBody') }}
      <a href="mailto:privacy@30blackbirds.com">privacy@30blackbirds.com</a>
    </GTAlert>

    <p>{{ t('dpa.intro') }}</p>

    <h2>1. {{ t('dpa.scopeHeading') }}</h2>
    <p>{{ t('dpa.scope') }}</p>

    <h2>2. {{ t('dpa.processingHeading') }}</h2>
    <ul>
      <li>{{ t('dpa.processing.purpose') }}</li>
      <li>{{ t('dpa.processing.duration') }}</li>
      <li>{{ t('dpa.processing.dataTypes') }}</li>
      <li>{{ t('dpa.processing.subjects') }}</li>
    </ul>

    <h2>3. {{ t('dpa.securityHeading') }}</h2>
    <ul>
      <li>{{ t('dpa.security.encryption') }}</li>
      <li>{{ t('dpa.security.access') }}</li>
      <li>{{ t('dpa.security.audit') }}</li>
      <li>{{ t('dpa.security.incident') }}</li>
    </ul>

    <h2>4. {{ t('dpa.subProcessorsHeading') }}</h2>
    <p>
      {{ t('dpa.subProcessors') }}
      <NuxtLink to="/sub-processors">{{ t('privacy.subProcessorsLink') }}</NuxtLink>.
    </p>

    <h2>5. {{ t('dpa.terminationHeading') }}</h2>
    <p>{{ t('dpa.termination') }}</p>

    <h2>6. {{ t('dpa.lawHeading') }}</h2>
    <p>{{ t('dpa.law') }}</p>
  </TextPage>
</template>
