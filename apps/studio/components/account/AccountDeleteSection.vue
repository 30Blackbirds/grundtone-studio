<script setup lang="ts">
  import { deleteUser, signOut, useSession } from '~~/lib/auth-client'
  import { authErrorText } from '~~/lib/own-account-errors'
  import {
    checkAccountDeletionGuards,
    type AccountDeletionGuardResult,
  } from '~~/composables/useAccountDeletionGuards'

  const { t } = useI18n()
  const session = useSession()
  // With company sign-in Studio has no password to ask for, and only its own data goes.
  const managedByIdp = useManagedByIdp()

  const showConfirm = ref(false)
  const password = ref('')
  const pending = ref(false)
  const error = ref<string | null>(null)

  // The page can be here before the session is, and nobody has no teams: ask when
  // the person is known, and offer nothing until there is an answer.
  const userId = computed(() => session.value.data?.user?.id)
  const guard = ref<AccountDeletionGuardResult | null>(null)
  watch(
    userId,
    async (id) => {
      guard.value = id ? await checkAccountDeletionGuards(id) : null
    },
    { immediate: true },
  )

  function ask() {
    password.value = ''
    error.value = null
    showConfirm.value = true
  }

  async function submit() {
    if (guard.value?.blocked !== false) return
    pending.value = true
    error.value = null
    const res = await deleteUser(managedByIdp.value ? {} : { password: password.value })
    pending.value = false
    if (res.error) {
      error.value = authErrorText(t, res.error, 'account.delete.error')
      return
    }
    await signOut()
    await navigateTo({ path: '/login', query: { deleted: 'success' } })
  }
</script>

<template>
  <div class="flex flex-col gap-4">
    <GTAlert v-if="guard?.blocked" variant="warning" :heading="t('account.delete.blocked')">
      <ul class="pl-6 mb-0">
        <li v-for="org in guard.soleOwnerOrgs" :key="org.orgId">
          {{ t('account.delete.soleOwner', { org: org.orgName }) }}
          <NuxtLink :to="`/orgs/${org.orgSlug}/members`">{{
            t('account.delete.makeOwner')
          }}</NuxtLink>
        </li>
      </ul>
    </GTAlert>
    <template v-else>
      <p class="m-0">{{ t(managedByIdp ? 'account.delete.bodyIdp' : 'account.delete.body') }}</p>
      <div>
        <GTButton variant="negative" :disabled="!guard" @click="ask">{{
          t('account.delete.submit')
        }}</GTButton>
      </div>
      <GTConfirmDialog
        v-model:open="showConfirm"
        :title="t('account.delete.ask')"
        :confirm-label="t('account.delete.submit')"
        :cancel-label="t('app.cancel')"
        :close-label="t('app.close')"
        :confirm-disabled="!managedByIdp && !password"
        :loading="pending"
        destructive
        @confirm="submit"
      >
        <form class="flex flex-col gap-4" @submit.prevent="submit">
          <p class="m-0">{{ t('account.delete.final') }}</p>
          <GTPasswordInput
            v-if="!managedByIdp"
            v-model="password"
            :show-label="t('auth.showPassword')"
            :hide-label="t('auth.hidePassword')"
            :label="t('auth.password')"
            required
            autocomplete="current-password"
          />
          <GTAlert v-if="error" variant="error" :heading="error" />
        </form>
      </GTConfirmDialog>
    </template>
  </div>
</template>
