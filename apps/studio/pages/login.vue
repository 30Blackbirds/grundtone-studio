<script setup lang="ts">
  import { authClient, signIn } from '~~/lib/auth-client'
  import { solveAltchaChallenge } from '~~/composables/useAltcha'
  import { companyFailure } from '~~/lib/company-sign-in'
  import { ownAccountError } from '~~/lib/own-account-errors'

  definePageMeta({ layout: 'auth' })

  const { t } = useI18n()
  const authMode = useAuthMode()
  const emailLinks = useEmailLinks()
  const companySignIn = useCompanySignIn()
  const { allowed: maySignUp, next, linkTo } = useSignUp()
  const route = useRoute()
  const email = ref('')
  const password = ref('')
  const error = ref<string | null>(null)
  const pending = ref(false)

  const redirect = computed(() => (route.query.redirect as string) || '/dashboard')
  // The IdP's own page does the signing in; this only hands the visitor over,
  // and carries on to where they were going.
  const idpHref = computed(() => `/api/oidc/login?next=${encodeURIComponent(redirect.value)}`)
  const companyError = computed(() => companyFailure(route.query.company))
  const deleted = computed(() => route.query.deleted === 'success')
  const resetSuccess = computed(() => route.query.reset === 'success')

  // ── Magic-link (task #13, the R9 prototype's "eller"-path) ────────────────
  // Shares the email field with the password form. The auth service's
  // magic-link plugin is live (POST sign-in/magic-link, 5 min expiry; Studio's
  // own accounts: 10, server/lib/own-accounts/links.ts). The
  // captcha header is sent defensively: the path isn't in ALTCHA's guard set
  // today, but if [auth] adds it (flagged), studio already complies.
  const magicPending = ref(false)
  const magicSent = ref(false)
  const magicError = ref<string | null>(null)

  async function sendMagicLink() {
    magicError.value = null
    if (!email.value) {
      magicError.value = t('auth.login.magicLink.emailRequired')
      return
    }
    magicPending.value = true
    try {
      const captchaToken = authMode.value === 'local' ? '' : await solveAltchaChallenge()
      const headers: Record<string, string> = {}
      if (captchaToken) headers['x-captcha-response'] = captchaToken

      const res = await signIn.magicLink({
        email: email.value,
        callbackURL: redirect.value,
        fetchOptions: { headers },
      })
      if (res.error) {
        const own = ownAccountError(res.error)
        magicError.value = own
          ? t(`auth.login.errors.${own}`)
          : (res.error.message ?? t('auth.login.magicLink.error'))
        return
      }
      magicSent.value = true
    } catch {
      magicError.value = t('auth.captchaError')
    } finally {
      magicPending.value = false
    }
  }

  async function submit() {
    pending.value = true
    error.value = null
    try {
      const captchaToken = authMode.value === 'local' ? '' : await solveAltchaChallenge()
      const headers: Record<string, string> = {}
      if (captchaToken) headers['x-captcha-response'] = captchaToken

      const res = await signIn.email({
        email: email.value,
        password: password.value,
        fetchOptions: { headers },
      })
      if (res.error) {
        const own = ownAccountError(res.error)
        const unconfirmed =
          own === 'email_unverified' ||
          (res.error as { code?: string }).code === 'EMAIL_NOT_VERIFIED'
        if (unconfirmed && emailLinks.value) {
          // The next page says that a link was sent. The auth service sends one
          // by itself; for an own account it is asked for here.
          if (own) {
            await authClient.sendVerificationEmail({
              email: email.value,
              callbackURL: redirect.value,
            })
          }
          await navigateTo({
            path: '/verify-email',
            query: { email: email.value, ...(own && next.value ? { redirect: next.value } : {}) },
          })
          return
        }
        if (own) {
          error.value = t(`auth.login.errors.${own}`)
          return
        }
        error.value = res.error.message ?? t('auth.login.error')
        return
      }
      await navigateTo(redirect.value)
    } catch {
      error.value = t('auth.captchaError')
    } finally {
      pending.value = false
    }
  }
</script>

<template>
  <AuthCard :title="t('auth.login.title')">
    <GTAlert v-if="deleted" variant="success" :heading="t('auth.login.deleted')" class="mb-4" />
    <GTAlert
      v-if="companyError"
      variant="error"
      :heading="t(`auth.oidc.errors.${companyError}`)"
      class="mb-4"
    />
    <div v-if="authMode === 'oidc'" class="flex flex-col gap-4">
      <p class="m-0 text-tertiary">{{ t('auth.oidc.intro') }}</p>
      <GTButton as="a" :href="idpHref" block>
        {{ t(companyError ? 'auth.oidc.retry' : 'auth.oidc.continue') }}
      </GTButton>
    </div>
    <template v-else>
      <GTAlert
        v-if="resetSuccess"
        variant="success"
        :heading="t('auth.login.resetSuccess')"
        class="mb-4"
      />

      <form class="flex flex-col gap-4" @submit.prevent="submit">
        <GTInput
          v-model="email"
          type="email"
          :label="t('auth.email')"
          required
          autocomplete="email"
        />
        <GTPasswordInput
          v-model="password"
          :label="t('auth.password')"
          required
          autocomplete="current-password"
        />
        <GTAlert
          v-if="error"
          variant="error"
          :heading="error"
          :aria-label="t('auth.login.error')"
        />
        <GTButton type="submit" :loading="pending" block>{{ t('auth.login.submit') }}</GTButton>
      </form>

      <!-- "eller"-separator + the other ways in — the R9 prototype's secondary path. -->
      <div
        v-if="emailLinks || companySignIn"
        class="auth-separator text-tertiary text-sm"
        aria-hidden="true"
      >
        {{ t('auth.login.or') }}
      </div>
      <template v-if="emailLinks">
        <GTAlert
          v-if="magicSent"
          variant="success"
          :heading="t('auth.login.magicLink.sentHeading')"
        >
          {{
            t(`auth.login.magicLink.${authMode === 'local' ? 'sentBodyOwn' : 'sentBody'}`, {
              email,
            })
          }}
        </GTAlert>
        <template v-else>
          <GTAlert v-if="magicError" variant="error" :heading="magicError" />
          <GTButton variant="outlined" block :loading="magicPending" @click="sendMagicLink">
            {{ t('auth.login.magicLink.send') }}
          </GTButton>
        </template>
      </template>
      <GTButton
        v-if="companySignIn"
        as="a"
        :href="idpHref"
        variant="outlined"
        block
        :class="{ 'mt-3': emailLinks }"
      >
        {{ t('auth.oidc.company') }}
      </GTButton>

      <!-- Secondary paths gathered under the form, centred ([designer] 2026-09-17):
           login link above, then forgot password, then sign up. -->
      <div class="flex flex-col items-center gap-2 mt-4 text-sm">
        <NuxtLink to="/forgot-password" class="auth-card__standalone-link">
          {{ t('auth.login.forgotPassword') }}
        </NuxtLink>
        <p v-if="maySignUp" class="m-0 text-tertiary">
          {{ t('auth.login.noAccount') }}
          <NuxtLink :to="linkTo('/signup')">{{ t('auth.login.createAccount') }}</NuxtLink>
        </p>
      </div>
    </template>
  </AuthCard>
</template>
