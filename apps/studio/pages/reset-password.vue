<script setup lang="ts">
  import { resetPassword } from '~~/lib/auth-client'
  import { ownAccountError } from '~~/lib/own-account-errors'
  import { readLinkFragment } from '~~/lib/verify-flow'

  definePageMeta({ layout: 'auth' })

  const { t } = useI18n()
  const route = useRoute()

  const authMode = useAuthMode()

  // Studio's own links carry the token in the fragment, which only the browser
  // sees; the auth service's carry it in the query.
  const fromFragment = ref<string>()
  const next = ref<string>()
  const ready = ref(false)
  onMounted(() => {
    const link = readLinkFragment()
    fromFragment.value = link.token
    next.value = link.next
    ready.value = true
  })
  const token = computed(
    () => fromFragment.value ?? (route.query.token as string | undefined) ?? null,
  )
  const linkRefused = ref(false)
  const hasInvalidToken = computed(() => route.query.error === 'INVALID_TOKEN')
  const canReset = computed(() => Boolean(token.value) && !hasInvalidToken.value)

  const password = ref('')
  const confirmPassword = ref('')
  const pending = ref(false)
  const done = ref(false)
  const error = ref<string | null>(null)

  async function submit() {
    if (!token.value) return
    if (password.value !== confirmPassword.value) {
      error.value = t('auth.resetPassword.mismatch')
      return
    }
    pending.value = true
    error.value = null
    const res = await resetPassword({
      newPassword: password.value,
      token: token.value,
    })
    pending.value = false
    if (res.error) {
      const own = ownAccountError(res.error)
      linkRefused.value = own === 'link_invalid' || own === 'link_expired'
      error.value = own
        ? t(`auth.login.errors.${own}`)
        : (res.error.message ?? t('auth.resetPassword.error'))
      return
    }
    done.value = true
    setTimeout(() => {
      navigateTo({
        path: '/login',
        query: { reset: 'success', ...(next.value ? { redirect: next.value } : {}) },
      })
    }, 3000)
  }
</script>

<template>
  <AuthCard :title="t(`auth.resetPassword.${authMode === 'local' ? 'titleOwn' : 'title'}`)">
    <template v-if="linkRefused || (ready && (hasInvalidToken || !token))">
      <GTAlert variant="error" :heading="t('auth.resetPassword.invalidToken')" />
      <p class="m-0">
        <NuxtLink to="/forgot-password">{{ t('auth.resetPassword.requestNewLink') }}</NuxtLink>
      </p>
    </template>

    <template v-else-if="done">
      <GTAlert variant="success" :heading="t('auth.resetPassword.success')" />
    </template>

    <template v-else-if="canReset">
      <p v-if="authMode === 'local'" class="m-0">{{ t('auth.resetPassword.rule') }}</p>
      <form class="flex flex-col gap-4" @submit.prevent="submit">
        <GTPasswordInput
          v-model="password"
          :show-label="t('auth.showPassword')"
          :hide-label="t('auth.hidePassword')"
          :label="t('auth.resetPassword.newPassword')"
          required
          autocomplete="new-password"
        />
        <GTPasswordInput
          v-model="confirmPassword"
          :show-label="t('auth.showPassword')"
          :hide-label="t('auth.hidePassword')"
          :label="t('auth.resetPassword.confirmPassword')"
          required
          autocomplete="new-password"
        />
        <GTAlert
          v-if="error"
          variant="error"
          :heading="error"
          :aria-label="t('auth.resetPassword.error')"
        />
        <GTButton type="submit" :loading="pending" block>{{
          t('auth.resetPassword.submit')
        }}</GTButton>
      </form>
    </template>

    <p class="m-0">
      <NuxtLink to="/login">
        {{ t('auth.forgotPassword.backToLogin') }}
      </NuxtLink>
    </p>
  </AuthCard>
</template>
