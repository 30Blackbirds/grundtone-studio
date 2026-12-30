<script setup lang="ts">
  import { authClient } from '~~/lib/auth-client'
  import { thrownInvitationErrorKey } from '~~/lib/invitation-errors'

  definePageMeta({ layout: 'auth' })

  const { t } = useI18n()
  const route = useRoute()
  const authMode = useAuthMode()
  const { allowed: maySignUp } = useSignUp(route.path)
  // Named token, so that a trace never carries it (lib/scrub-links.ts).
  const invitationId = computed(() => route.params.token as string)

  const session = await authClient.getSession()
  const email = computed(() => (session.data?.session ? (session.data.user.email ?? '') : null))

  interface InvitationPreview {
    id: string
    role: 'viewer' | 'editor' | 'admin'
    status: string
    expiresAt: string
    expired: boolean
    projectId: string
    projectName: string
  }

  const { data: invitation } = await useAsyncData(
    () => `project-invitation-${invitationId.value}`,
    () =>
      $fetch<InvitationPreview>(`/api/invitations/project/${invitationId.value}`, {
        headers: useRequestHeaders(['cookie']),
      }).catch(() => null),
  )

  // Said before anyone presses; the server has the last word either way.
  const usable = computed(() => invitation.value?.status === 'pending' && !invitation.value.expired)

  const accepting = ref(false)
  const acceptError = ref<string | null>(null)

  async function accept() {
    accepting.value = true
    acceptError.value = null
    try {
      await $fetch(`/api/invitations/project/${invitationId.value}/accept`, { method: 'POST' })
      if (invitation.value?.projectId) {
        await navigateTo('/dashboard')
      }
    } catch (err) {
      acceptError.value = t(thrownInvitationErrorKey(err))
    } finally {
      accepting.value = false
    }
  }

  const declining = ref(false)

  async function decline() {
    declining.value = true
    acceptError.value = null
    try {
      await $fetch(`/api/invitations/project/${invitationId.value}/decline`, { method: 'POST' })
      await navigateTo('/dashboard')
    } catch (err) {
      acceptError.value = t(thrownInvitationErrorKey(err))
    } finally {
      declining.value = false
    }
  }
</script>

<template>
  <AuthCard :title="t('projectInvitation.title')">
    <template v-if="!invitation || !usable">
      <GTAlert
        variant="error"
        :heading="t(invitation?.expired ? 'projectInvitation.expired' : 'invitation.notFound')"
      />
      <p class="m-0">
        <NuxtLink to="/dashboard">{{ t('invitation.toStudio') }}</NuxtLink>
      </p>
    </template>
    <template v-else>
      <p class="m-0">
        {{
          t('projectInvitation.body', {
            project: invitation.projectName,
            role: t(`projectMembers.roles.${invitation.role}`),
          })
        }}
      </p>
      <InvitationAnswer
        :path="route.path"
        :email="email"
        :can-sign-up="authMode === 'local' && maySignUp"
        can-decline
        :accepting="accepting"
        :declining="declining"
        :error="acceptError"
        @accept="accept"
        @decline="decline"
      />
    </template>
  </AuthCard>
</template>
