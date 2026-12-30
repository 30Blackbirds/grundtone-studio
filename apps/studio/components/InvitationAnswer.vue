<script setup lang="ts">
  import { authClient } from '~~/lib/auth-client'

  // The part both kinds of invitation share: who is signed in, and the ways on.
  const props = defineProps<{
    /** This page, to come back to after sign-in. */
    path: string
    /** Who is signed in; null when nobody is. */
    email: string | null
    canSignUp: boolean
    /** Without a way to decline, the person can only leave it for later. */
    canDecline: boolean
    accepting: boolean
    declining: boolean
    error: string | null
  }>()
  defineEmits<{ accept: []; decline: [] }>()

  const { t } = useI18n()
  const login = computed(() => `/login?redirect=${props.path}`)
  const switching = ref(false)

  async function useAnotherAccount() {
    switching.value = true
    await authClient.signOut()
    await navigateTo(login.value)
  }
</script>

<template>
  <template v-if="email === null">
    <p class="m-0">{{ t('invitation.signInRequired') }}</p>
    <div class="flex flex-col gap-3">
      <GTButton as="a" :href="login" block>{{ t('auth.login.submit') }}</GTButton>
      <GTButton
        v-if="canSignUp"
        as="a"
        :href="`/signup?redirect=${path}`"
        variant="secondary"
        block
      >
        {{ t('auth.signup.submit') }}
      </GTButton>
    </div>
  </template>
  <template v-else>
    <p class="m-0">{{ t('invitation.signedInAs', { email }) }}</p>
    <GTAlert v-if="error" variant="error" :heading="error" />
    <div class="flex flex-wrap gap-3">
      <GTButton v-if="error" variant="secondary" :loading="switching" @click="useAnotherAccount">
        {{ t('invitation.otherAccount') }}
      </GTButton>
      <template v-else>
        <GTButton :loading="accepting" :disabled="declining" @click="$emit('accept')">
          {{ t('invitation.accept') }}
        </GTButton>
        <GTButton
          variant="secondary"
          :loading="declining"
          :disabled="accepting"
          @click="$emit('decline')"
        >
          {{ t(canDecline ? 'invitation.reject' : 'invitation.later') }}
        </GTButton>
      </template>
    </div>
  </template>
</template>
