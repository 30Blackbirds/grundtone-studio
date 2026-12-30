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
</script>

<template>
  <section class="p-6 flex flex-col gap-8">
    <GTPageHeader :title="t('account.title')" :description="session.data?.user?.email" />

    <AccountVerificationBanner />

    <GTAlert v-if="managedByIdp" variant="info" :heading="t('account.idpManagedHeading')">
      {{ t('account.idpManaged') }}
    </GTAlert>
    <template v-else-if="managedByIdp === false">
      <section class="settings-part">
        <h2 class="m-0">{{ t('account.profile.title') }}</h2>
        <AccountProfileForm />
      </section>
      <section class="settings-part">
        <h2 class="m-0">{{ t('account.profile.emailLabel') }}</h2>
        <AccountEmailForm />
      </section>
      <section class="settings-part">
        <h2 class="m-0">{{ t('auth.password') }}</h2>
        <AccountPasswordForm />
      </section>
    </template>

    <section v-if="hasSessions" class="settings-part">
      <h2 class="m-0">{{ t('account.sessions.title') }}</h2>
      <AccountSessions />
    </section>

    <section class="settings-part">
      <h2 class="m-0">{{ t('account.organizations.title') }}</h2>
      <AccountOrganizationsList />
    </section>

    <section class="settings-part">
      <h2 class="m-0">{{ t('account.privacy.title') }}</h2>
      <AccountDataExport />
    </section>

    <section class="settings-part">
      <h2 class="m-0">{{ t('account.delete.title') }}</h2>
      <AccountDeleteSection />
    </section>
  </section>
</template>
