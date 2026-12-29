<script setup lang="ts">
  import { deleteUser, signOut, useSession } from '~~/lib/auth-client'
  import { authErrorText } from '~~/lib/own-account-errors'
  import { checkAccountDeletionGuards } from '~~/composables/useAccountDeletionGuards'

  const { t } = useI18n()
  const session = useSession()
  const authMode = useAuthMode()
  // With company sign-in Studio has no password to ask for, and only its own data goes.
  const managedByIdp = computed(() => authMode.value === 'oidc')

  const showConfirm = ref(false)
  const password = ref('')
  const pending = ref(false)
  const error = ref<string | null>(null)

  const { data: guard } = await useAsyncData('account-delete-guard', () =>
    checkAccountDeletionGuards(session.value.data?.user?.id),
  )

  async function submit() {
    if (guard.value?.blocked) return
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
  <GTCard :title="t('account.delete.title')" class="border-error">
    <p class="text-tertiary">
      {{ t(managedByIdp ? 'account.delete.bodyIdp' : 'account.delete.body') }}
    </p>

    <template v-if="guard?.blocked">
      <GTAlert variant="warning" :heading="t('account.delete.blocked')">
        <ul class="pl-6 mb-0">
          <li v-for="org in guard.soleOwnerOrgs" :key="org.orgId">
            {{ t('account.delete.soleOwner', { org: org.orgName }) }}
            —
            <NuxtLink :to="`/orgs/${org.orgSlug}/settings`">{{
              t('account.organizations.settings')
            }}</NuxtLink>
          </li>
        </ul>
      </GTAlert>
    </template>

    <template v-else>
      <GTButton v-if="!showConfirm" variant="outlined" @click="showConfirm = true">
        {{ t('account.delete.submit') }}
      </GTButton>

      <form v-else class="flex flex-col gap-4 mt-4" @submit.prevent="submit">
        <GTPasswordInput
          v-if="!managedByIdp"
          v-model="password"
          :label="t('account.delete.password')"
          required
          autocomplete="current-password"
        />
        <GTAlert v-if="error" variant="error" :heading="error" />
        <div class="flex gap-3 justify-end">
          <GTButton type="button" variant="secondary" @click="showConfirm = false">
            {{ t('app.cancel') }}
          </GTButton>
          <GTButton type="submit" variant="primary" :loading="pending">
            {{ t('account.delete.confirm') }}
          </GTButton>
        </div>
      </form>
    </template>
  </GTCard>
</template>
