<script setup lang="ts">
  import { ownsIdentity } from '~~/lib/account-identity'
  import { authClient, organization } from '~~/lib/auth-client'
  import { invitationErrorKey } from '~~/lib/invitation-errors'
  import { orgWrites } from '~~/lib/org-writes'

  definePageMeta({ layout: 'auth' })

  const { t } = useI18n()
  const route = useRoute()
  // The page decides what to ask for from the mode, so wait for it.
  await useFetch('/api/features', { key: 'features' })
  const authMode = useAuthMode()
  const { allowed: maySignUp } = useSignUp(route.path)
  const isOwn = ownsIdentity(authMode.value)
  // Named token, so that a trace never carries it (lib/scrub-links.ts).
  const invitationId = computed(() => route.params.token as string)

  const session = await authClient.getSession()
  const email = computed(() => (session.data?.session ? (session.data.user.email ?? '') : null))

  // When Studio owns the teams the link carries a one-use token and there is no preview of
  // who invited whom: only the signed-in, invited address can accept it.
  const { data: invitation } = await useAsyncData(`invitation-${invitationId.value}`, async () => {
    if (isOwn) return { organizationName: '' }
    const res = await organization.getInvitation({
      query: { id: invitationId.value },
      fetchOptions: { headers: useRequestHeaders(['cookie']) as HeadersInit },
    })
    return res.data
  })

  // The auth service shows an invitation only to someone who is signed in.
  const missing = computed(() => email.value !== null && !invitation.value)

  const accepting = ref(false)
  const acceptError = ref<string | null>(null)

  async function accept() {
    accepting.value = true
    acceptError.value = null
    const res = await orgWrites.acceptInvitation(invitationId.value)
    accepting.value = false
    if (res.error) {
      acceptError.value = t(invitationErrorKey(res.error))
      return
    }
    const acceptedOrgId = res.data?.invitation?.organizationId
    if (acceptedOrgId && !isOwn) {
      await organization.setActive({ organizationId: acceptedOrgId })
    }
    await navigateTo('/dashboard')
  }

  async function reject() {
    if (!isOwn) await organization.rejectInvitation({ invitationId: invitationId.value })
    await navigateTo('/dashboard')
  }
</script>

<template>
  <AuthCard :title="t('invitation.title')">
    <template v-if="missing">
      <GTAlert variant="error" :heading="t('invitation.notFound')" />
      <p class="m-0">
        <NuxtLink to="/dashboard">{{ t('invitation.toStudio') }}</NuxtLink>
      </p>
    </template>
    <template v-else>
      <p class="m-0">
        {{
          invitation?.organizationName
            ? t('invitation.body', { org: invitation.organizationName })
            : t('invitation.bodyGeneric')
        }}
      </p>
      <InvitationAnswer
        :path="route.path"
        :email="email"
        :can-sign-up="authMode === 'local' && maySignUp"
        :can-decline="!isOwn"
        :accepting="accepting"
        :declining="false"
        :error="acceptError"
        @accept="accept"
        @decline="reject"
      />
    </template>
  </AuthCard>
</template>
