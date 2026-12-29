<script setup lang="ts">
  import { ownsIdentity } from '~~/lib/account-identity'
  import { useSession } from '~~/lib/auth-client'

  definePageMeta({ layout: 'app' })

  const session = useSession()
  const { t } = useI18n()
  const authMode = useAuthMode()
  // With company sign-in, name, e-mail and password belong to the identity
  // provider. The sessions are Studio's own, unless the auth service keeps them.
  const managedByIdp = useManagedByIdp()
  const hasSessions = computed(() => ownsIdentity(authMode.value))
  const tabs = computed(() => [
    { id: 'profile', label: t('account.tabs.profile') },
    { id: 'security', label: t('account.tabs.security') },
    { id: 'organizations', label: t('account.tabs.organizations') },
    { id: 'privacy', label: t('account.tabs.privacy') },
  ])
</script>

<template>
  <section class="p-6 max-w-3xl">
    <header class="mb-6">
      <h1 class="m-0">{{ t('account.title') }}</h1>
      <p v-if="session.data?.user?.email" class="text-tertiary mt-2 mb-0">
        {{ session.data.user.email }}
      </p>
    </header>

    <AccountVerificationBanner class="mb-6" />

    <GTTabs :tabs="tabs">
      <GTTabPanel id="profile">
        <GTCard :title="t('account.tabs.profile')">
          <p v-if="managedByIdp" class="m-0 text-tertiary">{{ t('account.idpManaged') }}</p>
          <template v-else-if="managedByIdp === false">
            <AccountProfileForm />
            <hr class="my-6" />
            <AccountEmailForm />
          </template>
        </GTCard>
      </GTTabPanel>

      <GTTabPanel id="security">
        <GTCard v-if="managedByIdp === false" :title="t('auth.password')" class="mb-6">
          <AccountPasswordForm />
        </GTCard>
        <GTCard v-if="hasSessions" :title="t('account.sessions.title')">
          <AccountSessions />
        </GTCard>
      </GTTabPanel>

      <GTTabPanel id="organizations">
        <GTCard :title="t('account.tabs.organizations')">
          <AccountOrganizationsList />
        </GTCard>
      </GTTabPanel>

      <GTTabPanel id="privacy">
        <GTCard :title="t('account.privacy.export')" class="mb-6">
          <AccountDataExport />
        </GTCard>
        <AccountDeleteSection />
      </GTTabPanel>
    </GTTabs>
  </section>
</template>
