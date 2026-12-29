<script setup lang="ts">
  import { changeEmail } from '~~/lib/auth-client'
  import { authErrorText } from '~~/lib/own-account-errors'

  const { t } = useI18n()
  const identity = useAccountIdentity()
  const config = useRuntimeConfig()
  const emailLinks = useEmailLinks()

  const newEmail = ref('')
  const pending = ref(false)
  const sent = ref(false)
  const error = ref<string | null>(null)

  const currentEmail = computed(() => identity.value.email)
  const emailVerified = computed(() => identity.value.emailVerified)

  // Studio's own accounts: a change that waits is shown until it is done or cancelled.
  const isOwn = computed(() => identity.value.mode === 'local')
  const waiting = ref<{ newEmail: string; waitingFor: 'current' | 'new' } | null>(null)
  async function loadWaiting() {
    if (!isOwn.value) return
    const res = await $fetch<{ waiting: typeof waiting.value }>('/api/account/email-change').catch(
      () => null,
    )
    waiting.value = res?.waiting ?? null
  }
  watch(isOwn, loadWaiting, { immediate: true })

  async function submit() {
    pending.value = true
    sent.value = false
    error.value = null
    const callbackURL = `${config.public.appUrl || window.location.origin}/account`
    const res = await changeEmail({
      newEmail: newEmail.value,
      callbackURL,
    })
    pending.value = false
    if (res.error) {
      error.value = authErrorText(t, res.error, 'account.email.error')
      return
    }
    newEmail.value = ''
    if (isOwn.value) return loadWaiting()
    sent.value = true
  }
</script>

<template>
  <div class="flex flex-col gap-4">
    <GTInput :model-value="currentEmail" :label="t('account.profile.emailLabel')" readonly />
    <p class="text-tertiary text-sm m-0">
      {{
        emailVerified ? t('account.profile.emailVerified') : t('account.profile.emailNotVerified')
      }}
    </p>

    <p v-if="identity.managedByIdp" class="text-tertiary text-sm m-0">
      {{ t('account.email.managedByIdp') }}
    </p>

    <hr v-if="!identity.managedByIdp" class="my-2" />

    <AccountEmailWaiting
      v-if="waiting"
      v-bind="waiting"
      :email="currentEmail"
      @cancelled="waiting = null"
    />

    <p v-else-if="isOwn && !emailLinks" class="text-tertiary m-0">
      {{ t('account.email.noMail') }}
    </p>

    <form v-else-if="!identity.managedByIdp" class="flex flex-col gap-4" @submit.prevent="submit">
      <GTInput
        v-model="newEmail"
        type="email"
        :label="t('account.email.newEmail')"
        required
        autocomplete="email"
      />
      <!-- Better Auth sends the change-confirmation to the CURRENT address
           (ownership proof — required for verified users). The copy must say
           so, or users watch the wrong inbox. -->
      <p class="text-tertiary text-sm m-0">
        {{ t(isOwn ? 'account.email.flowHintOwn' : 'account.email.flowHint') }}
      </p>
      <GTAlert
        v-if="sent"
        variant="success"
        :heading="t('account.email.pending', { email: currentEmail })"
      />
      <GTAlert v-if="error" variant="error" :heading="error" />
      <div class="flex justify-end">
        <GTButton type="submit" :loading="pending">{{ t('account.email.submit') }}</GTButton>
      </div>
    </form>
  </div>
</template>
