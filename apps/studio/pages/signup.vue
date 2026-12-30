<script setup lang="ts">
  import { authClient, signUp } from '~~/lib/auth-client'
  import { solveAltchaChallenge } from '~~/composables/useAltcha'
  import { ownAccountError } from '~~/lib/own-account-errors'

  definePageMeta({ layout: 'auth' })

  const { t } = useI18n()
  const authMode = useAuthMode()
  const { signUp: policy, next, allowed, linkTo } = useSignUp()
  const own = computed(() => authMode.value === 'local')
  // Accounts are created at the identity provider.
  watch(authMode, (m) => m === 'oidc' && navigateTo('/login'), { immediate: true })
  const name = ref('')
  const email = ref('')
  const password = ref('')
  const error = ref<string | null>(null)
  const pending = ref(false)

  /** One of Studio's own accounts: the password is chosen through the link in the e-mail. */
  const createOwn = () =>
    authClient.$fetch('/sign-up/email', {
      method: 'POST',
      body: { name: name.value, email: email.value, callbackURL: next.value },
    })

  async function createCentral() {
    const captchaToken = await solveAltchaChallenge()
    const headers: Record<string, string> = {}
    if (captchaToken) headers['x-captcha-response'] = captchaToken
    return signUp.email({
      email: email.value,
      password: password.value,
      name: name.value,
      callbackURL: '/dashboard',
      fetchOptions: { headers },
    })
  }

  async function submit() {
    pending.value = true
    error.value = null
    try {
      const res = await (own.value ? createOwn() : createCentral())
      if (res.error) {
        const code = ownAccountError(res.error)
        error.value = code
          ? t(`auth.login.errors.${code}`)
          : (res.error.message ?? t('auth.signup.error'))
        return
      }
      await navigateTo({
        path: '/verify-email',
        query: { email: email.value, ...(own.value && next.value ? { redirect: next.value } : {}) },
      })
    } catch {
      error.value = t(own.value ? 'auth.signup.error' : 'auth.captchaError')
    } finally {
      pending.value = false
    }
  }
</script>

<template>
  <AuthCard :title="t('auth.signup.title')">
    <GTAlert
      v-if="!allowed"
      variant="info"
      :heading="t(`auth.signup.${policy === 'invite' ? 'inviteOnly' : 'closed'}`)"
    >
      {{ t(`auth.signup.${policy === 'invite' ? 'inviteOnlyBody' : 'closedBody'}`) }}
    </GTAlert>
    <form v-else class="flex flex-col gap-4" @submit.prevent="submit">
      <GTInput v-model="name" :label="t('auth.name')" block required autocomplete="name" />
      <GTInput
        v-model="email"
        block
        type="email"
        :label="t('auth.email')"
        required
        autocomplete="email"
      />
      <p v-if="own" class="m-0 text-sm">{{ t('auth.signup.passwordLater') }}</p>
      <GTPasswordInput
        v-else
        v-model="password"
        :show-label="t('auth.showPassword')"
        :hide-label="t('auth.hidePassword')"
        :label="t('auth.password')"
        required
        autocomplete="new-password"
      />
      <GTAlert v-if="error" variant="error" :heading="error" :aria-label="t('auth.signup.error')" />
      <GTButton type="submit" :loading="pending" block>{{ t('auth.signup.submit') }}</GTButton>
    </form>
    <p class="m-0">
      {{ t('auth.signup.haveAccount') }}
      <NuxtLink :to="linkTo('/login')">{{ t('auth.signup.loginLink') }}</NuxtLink>
    </p>
  </AuthCard>
</template>
