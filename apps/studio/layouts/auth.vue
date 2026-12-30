<script setup lang="ts">
  import { isInformationalPath } from '~~/middleware/auth-decision'
  import { fieldStyle, WALL_COLORS } from '~~/utils/tones'

  const { t } = useI18n()
  const route = useRoute()

  // A page people read (terms, privacy, guides) is reached from the footer and
  // has no menu, so it needs a way back. On the way in, the visitor is going
  // forward, and the wall of brand colours keeps them company instead.
  const reading = computed(() => isInformationalPath(route.path))
</script>

<template>
  <div class="auth-shell" :class="{ 'auth-shell--reading': reading }">
    <GTSkipLink href="#main">{{ t('skip.toContent') }}</GTSkipLink>
    <div v-if="!reading" class="auth-wall" aria-hidden="true">
      <!-- The colours are example data, so they are bound, not themed. -->
      <span
        v-for="color in WALL_COLORS"
        :key="color"
        class="auth-wall__brand"
        :style="fieldStyle(color)"
      >
        <ToneBars :color="color" class="auth-wall__tones" on-field />
      </span>
    </div>
    <div class="auth-shell__page">
      <header class="auth-shell__top">
        <p class="auth-shell__name">
          <!-- Self-hosted on purpose, never a CDN: see public/brand/VENDORED.md. -->
          <img src="/brand/logo-32x32.png" width="24" height="24" alt="" class="brand-logo" />
          {{ t('app.name') }}
        </p>
        <LanguageSwitch />
      </header>
      <main id="main" class="auth-shell__main" tabindex="-1">
        <!-- One address for both: whoever is not signed in is sent on to sign in. -->
        <NuxtLink v-if="reading" to="/dashboard" class="auth-shell__back">
          {{ t('app.toStudio') }}
        </NuxtLink>
        <slot />
      </main>
      <AppFooter />
    </div>
    <GTToastContainer />
  </div>
</template>
