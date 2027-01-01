export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  css: ['~/assets/style.css'],
  // Set it with NUXT_PUBLIC_GRUNDTONE_API_KEY.
  runtimeConfig: { public: { grundtoneApiKey: '' } },
})
