<script setup lang="ts">
  import { authClient } from '~~/lib/auth-client'
  import { ownAccountError } from '~~/lib/own-account-errors'
  import { isSafeRelativePath, readLinkFragment } from '~~/lib/verify-flow'

  definePageMeta({ layout: 'auth' })

  const { t } = useI18n()
  const link = ref<ReturnType<typeof readLinkFragment> | null>(null)
  const pending = ref(false)
  const error = ref<string | null>(null)
  const wrongAccount = ref(false)

  // The fragment never reaches the server, so the page cannot know until now.
  onMounted(() => {
    link.value = readLinkFragment()
    if (!link.value.token) error.value = t('auth.login.errors.link_invalid')
  })

  // A press, not a script on load: a mail scanner may run scripts, and would
  // use the link up before the person gets to it.
  async function submit() {
    pending.value = true
    const res = await authClient.$fetch('/sign-in/link', {
      method: 'POST',
      body: { token: link.value?.token },
    })
    pending.value = false
    if (res.error) {
      const code = ownAccountError(res.error) ?? 'unavailable'
      wrongAccount.value = code === 'link_wrong_account'
      error.value = t(`auth.login.errors.${code}`)
      return
    }
    const next = link.value?.next
    await navigateTo(isSafeRelativePath(next) ? next : '/dashboard')
  }

  async function signOutAndRetry() {
    pending.value = true
    await authClient.signOut()
    error.value = null
    await submit()
  }
</script>

<template>
  <AuthCard :title="t('auth.login.title')">
    <template v-if="error">
      <GTAlert variant="error" :heading="error" />
      <GTButton v-if="wrongAccount" block class="mt-4" :loading="pending" @click="signOutAndRetry">
        {{ t('verifyDone.signOutRetry') }}
      </GTButton>
      <p v-else class="mt-4 mb-0 text-sm text-center">
        <NuxtLink to="/login" class="auth-card__standalone-link">
          {{ t('auth.signInLink.requestNew') }}
        </NuxtLink>
      </p>
    </template>
    <template v-else>
      <p>{{ t('auth.signInLink.body') }}</p>
      <GTButton block :loading="pending" :disabled="!link" @click="submit">
        {{ t('auth.login.submit') }}
      </GTButton>
    </template>
  </AuthCard>
</template>
