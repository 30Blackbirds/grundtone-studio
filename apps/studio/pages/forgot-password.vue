<script setup lang="ts">
  import { authClient } from '~~/lib/auth-client'
  import { solveAltchaChallenge } from '~~/composables/useAltcha'
  import { ownAccountError } from '~~/lib/own-account-errors'

  definePageMeta({ layout: 'auth' })

  const { t } = useI18n()
  const config = useRuntimeConfig()
  const authMode = useAuthMode()
  const emailLinks = useEmailLinks()
  const email = ref('')
  const pending = ref(false)
  const sent = ref(false)
  const error = ref<string | null>(null)

  async function submit() {
    pending.value = true
    error.value = null
    try {
      const captchaToken = authMode.value === 'local' ? '' : await solveAltchaChallenge()
      const headers: Record<string, string> = {}
      if (captchaToken) headers['x-captcha-response'] = captchaToken

      const redirectTo = `${config.public.appUrl || window.location.origin}/reset-password`
      const res = await authClient.requestPasswordReset({
        email: email.value,
        redirectTo,
        fetchOptions: { headers },
      })
      if (res.error) {
        const own = ownAccountError(res.error)
        error.value = own
          ? t(`auth.login.errors.${own}`)
          : (res.error.message ?? t('auth.forgotPassword.error'))
        return
      }
      sent.value = true
    } catch {
      error.value = t('auth.captchaError')
    } finally {
      pending.value = false
    }
  }
</script>

<template>
  <AuthCard :title="t('auth.forgotPassword.title')">
    <GTAlert
      v-if="!emailLinks"
      variant="warning"
      :heading="t('auth.login.errors.mail_unavailable')"
    />
    <p v-else-if="!sent" class="m-0">{{ t('auth.forgotPassword.body') }}</p>

    <GTAlert v-if="sent" variant="success" :heading="t('auth.forgotPassword.sent')">
      {{ t('auth.forgotPassword.sentBody', { email }) }}
    </GTAlert>

    <form v-else-if="emailLinks" class="flex flex-col gap-4" @submit.prevent="submit">
      <GTInput
        v-model="email"
        block
        type="email"
        :label="t('auth.email')"
        required
        autocomplete="email"
      />
      <GTAlert
        v-if="error"
        variant="error"
        :heading="error"
        :aria-label="t('auth.forgotPassword.error')"
      />
      <GTButton type="submit" :loading="pending" block>{{
        t('auth.forgotPassword.submit')
      }}</GTButton>
    </form>

    <p class="m-0">
      <NuxtLink to="/login">
        {{ t('auth.forgotPassword.backToLogin') }}
      </NuxtLink>
    </p>
  </AuthCard>
</template>
