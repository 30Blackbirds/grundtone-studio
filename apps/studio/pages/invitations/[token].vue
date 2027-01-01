<script setup lang="ts">
  import { ownsIdentity } from '~~/lib/account-identity'
  import { authClient, organization } from '~~/lib/auth-client'
  import { invitationErrorKey } from '~~/lib/invitation-errors'
  import { orgWrites } from '~~/lib/org-writes'
  import { teamRoleFrom, type Role } from '~~/utils/roles'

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

  interface Preview {
    organizationName: string
    organizationSlug?: string
    role: Role | null
    invitedBy: string | null
    clients: string[]
    brands: string[]
  }
  const {
    data: invitation,
    error: loadError,
    refresh,
  } = await useAsyncData<Preview | null>(`invitation-${invitationId.value}`, async () => {
    if (isOwn) {
      return ($fetch as (url: string) => Promise<Preview>)(
        `/api/org-invitations/${encodeURIComponent(invitationId.value)}`,
      ).catch((err) => {
        if (err?.statusCode === 404) return null
        throw err
      })
    }
    const res = await organization.getInvitation({
      query: { id: invitationId.value },
      fetchOptions: { headers: useRequestHeaders(['cookie']) as HeadersInit },
    })
    return (
      res.data && {
        organizationName: res.data.organizationName,
        role: teamRoleFrom(res.data.role),
        invitedBy: null,
        clients: [],
        brands: [],
      }
    )
  })

  // The auth service shows an invitation only to someone who is signed in.
  const missing = computed(() => !invitation.value && (isOwn || email.value !== null))
  const reach = computed(() => [
    ...(invitation.value?.clients ?? []),
    ...(invitation.value?.brands ?? []),
  ])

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
    const slug = invitation.value?.organizationSlug
    await navigateTo(slug ? `/orgs/${slug}` : '/dashboard')
  }

  const declining = ref(false)

  async function reject() {
    declining.value = true
    acceptError.value = null
    const res = isOwn
      ? await orgWrites.declineInvitation(invitationId.value)
      : await organization.rejectInvitation({ invitationId: invitationId.value })
    declining.value = false
    if (res.error) {
      acceptError.value = t(invitationErrorKey(res.error))
      return
    }
    await navigateTo('/dashboard')
  }
</script>

<template>
  <AuthCard :title="t('invitation.title')">
    <GTAlert v-if="loadError" variant="error" :heading="t('invitation.acceptError')">
      <GTButton size="sm" variant="secondary" @click="refresh()">{{ t('brands.retry') }}</GTButton>
    </GTAlert>
    <template v-else-if="missing">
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
        <template v-if="invitation?.role">{{
          t('invitation.role', { role: t(`members.roles.${invitation.role}`) })
        }}</template>
      </p>
      <p v-if="reach.length" class="m-0">
        {{ t('invitation.reach', { names: reach.join(', ') }) }}
      </p>
      <p v-if="invitation?.invitedBy" class="m-0">
        {{ t('invitation.by', { name: invitation.invitedBy }) }}
      </p>
      <InvitationAnswer
        :path="route.path"
        :email="email"
        :can-sign-up="authMode === 'local' && maySignUp"
        :accepting="accepting"
        :declining="declining"
        :error="acceptError"
        @accept="accept"
        @decline="reject"
      />
    </template>
  </AuthCard>
</template>
