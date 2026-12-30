<script setup lang="ts">
  // Statisk cookie-oplysningsside (jura consent-cookie-notat §2) — bevidst
  // INGEN pop-up/banner: Studio sætter kun nødvendige cookies, så der er intet
  // samtykke at indhente. Tilføjes Matomo senere, deployes banner + Matomo som
  // ÉN leverance (notatets §3-spec).
  definePageMeta({ layout: 'auth' })
  const { t } = useI18n()

  const rows = computed(() => [
    {
      cookie: t('legalCookies.sessionName'),
      purpose: t('legalCookies.sessionPurpose'),
      lifetime: t('legalCookies.sessionLifetime'),
    },
    {
      cookie: 'i18n_locale',
      purpose: t('legalCookies.localePurpose'),
      lifetime: t('legalCookies.localeLifetime'),
    },
  ])
</script>

<template>
  <TextPage :title="t('legalCookies.title')" :lead="t('legalCookies.intro')">
    <GTTable
      :caption="t('legalCookies.title')"
      :columns="[
        { key: 'cookie', label: t('legalCookies.colCookie') },
        { key: 'purpose', label: t('legalCookies.colPurpose') },
        { key: 'lifetime', label: t('legalCookies.colLifetime') },
      ]"
      :rows="rows"
      responsive
    />
    <p>{{ t('legalCookies.noConsentNote') }}</p>
    <p class="text-tertiary text-sm">{{ t('legalCookies.altchaNote') }}</p>
  </TextPage>
</template>
