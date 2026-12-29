<script setup lang="ts">
  import { authClient } from '~~/lib/auth-client'
  import { ownAccountError } from '~~/lib/own-account-errors'
  import { readLinkFragment, type LinkFragment } from '~~/lib/verify-flow'

  definePageMeta({ layout: 'auth' })

  const { t } = useI18n()
  const session = authClient.useSession()
  const link = ref<LinkFragment | null>(null)
  const pending = ref(false)
  const error = ref<string | null>(null)
  const wrongAccount = ref(false)
  const step = ref<'sent' | 'changed' | null>(null)

  onMounted(() => {
    link.value = readLinkFragment()
    if (!link.value.token) error.value = t('auth.login.errors.link_invalid')
  })

  // A press, not a script on load, as for every other link in an e-mail.
  async function submit() {
    pending.value = true
    const res = await authClient.$fetch<{ step: 'sent' | 'changed' }>('/change-email/confirm', {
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
    step.value = res.data?.step ?? null
  }

  async function signOutAndRetry() {
    pending.value = true
    await authClient.signOut()
    error.value = null
    await submit()
  }
</script>

<template>
  <AuthCard :title="t('changeEmail.title')">
    <template v-if="error">
      <GTAlert variant="error" :heading="error" />
      <GTButton v-if="wrongAccount" block class="mt-4" :loading="pending" @click="signOutAndRetry">
        {{ t('verifyDone.signOutRetry') }}
      </GTButton>
      <p v-else class="mt-4 mb-0 text-sm text-center">
        <NuxtLink to="/account" class="auth-card__standalone-link">
          {{ t('changeEmail.toAccount') }}
        </NuxtLink>
      </p>
    </template>
    <template v-else-if="step">
      <GTAlert variant="success" :heading="t(`changeEmail.${step}Heading`)">
        {{ t(`changeEmail.${step}Body`, { email: link?.email ?? '' }) }}
      </GTAlert>
      <p v-if="step === 'changed'" class="mt-4 mb-0 text-sm text-center">
        <NuxtLink :to="session.data ? '/account' : '/login'" class="auth-card__standalone-link">
          {{ t(session.data ? 'changeEmail.toAccount' : 'auth.login.submit') }}
        </NuxtLink>
      </p>
    </template>
    <template v-else>
      <p>{{ t('changeEmail.body', { email: link?.email ?? '' }) }}</p>
      <GTButton block :loading="pending" :disabled="!link" @click="submit">
        {{ t('changeEmail.submit') }}
      </GTButton>
    </template>
  </AuthCard>
</template>
