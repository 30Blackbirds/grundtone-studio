<script setup lang="ts">
  import { authClient } from '~~/lib/auth-client'
  import {
    isSafeRelativePath,
    ownVerifyResult,
    readLinkFragment,
    verifyApiUrl,
    VERIFY_STASH_KEY,
    type LinkFragment,
    type VerifyStash,
  } from '~~/lib/verify-flow'

  definePageMeta({ layout: 'auth' })

  const { t } = useI18n()
  const route = useRoute()

  // Studio's own accounts: a press confirms, not a script on load. A mail
  // scanner may run scripts, and would confirm an account that someone else
  // made with this person's address.
  const own = ref<LinkFragment | null>(null)
  const pending = ref(false)

  async function confirm() {
    pending.value = true
    const res = await authClient.$fetch('/verify-email', {
      method: 'POST',
      body: { token: own.value?.token },
    })
    await navigateTo(ownVerifyResult(res.error), { replace: true })
  }

  // Mail-linket lander HER (tillids-flowet: brugeren ser studio-domænet og
  // branded UI, og mail-scanneres GET af selve siden forbruger ikke tokenet).
  // Verifikationen sker via en FULD browser-navigation til BFF'ens verify-
  // endpoint — fetch duer ikke: Set-Cookie + redirect skal ske nativt.
  onMounted(() => {
    const link = readLinkFragment()
    if (link.token) {
      own.value = link
      keep({ ...link, own: true })
      return
    }

    const token = typeof route.query.token === 'string' ? route.query.token : null
    if (!token) {
      navigateTo('/verify/done?error=INVALID_TOKEN', { replace: true })
      return
    }

    keep({
      token,
      email: typeof route.query.email === 'string' ? route.query.email : undefined,
      next: isSafeRelativePath(route.query.callbackURL) ? route.query.callbackURL : undefined,
    })

    window.location.href = verifyApiUrl(token)
  })

  function keep(stash: VerifyStash) {
    try {
      sessionStorage.setItem(VERIFY_STASH_KEY, JSON.stringify(stash))
    } catch {
      // Privat browsing uden storage: flowet virker stadig, kun retry/resend-
      // genvejene på /verify/done mister deres data.
    }
  }
</script>

<template>
  <AuthCard v-if="own" :title="t('verify.ownTitle')">
    <p>{{ t('verify.ownBody', { email: own.email ?? '' }) }}</p>
    <GTButton block :loading="pending" @click="confirm">{{ t('verify.ownSubmit') }}</GTButton>
  </AuthCard>

  <AuthCard v-else :title="t('verify.title')">
    <div class="verify-spinner" aria-hidden="true" />
    <p class="text-tertiary">{{ t('verify.body') }}</p>
  </AuthCard>
</template>
