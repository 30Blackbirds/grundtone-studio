<script setup lang="ts">
  import { serverErrorText } from '~~/lib/server-errors'
  import { daysUntil } from '~~/utils/invite-expiry'
  import type { ProjectRole } from '~~/composables/useProjectRole'

  const props = defineProps<{ projectId: string; canManage: boolean }>()
  const { t } = useI18n()

  interface OrgMember {
    id: string
    userId: string
    role: string
    name: string | null
    // Email/name come from the central auth org payload and may be absent if
    // the org API doesn't embed the user object; the UI falls back accordingly.
    email: string | null
  }
  interface DirectMember {
    id: string
    userId: string
    role: ProjectRole
    name: string | null
    email: string | null
    createdAt: string
  }
  interface PendingInvitation {
    id: string
    email: string
    role: ProjectRole
    status: string
    expiresAt: string
    createdAt: string
  }
  interface MembersResponse {
    orgMembers: OrgMember[]
    direct: DirectMember[]
    pending: PendingInvitation[]
  }

  const { data, refresh } = await useAsyncData<MembersResponse>(
    () => `project-members-${props.projectId}`,
    () =>
      $fetch<MembersResponse>(`/api/projects/${props.projectId}/members`, {
        headers: useRequestHeaders(['cookie']),
      }),
    { default: () => ({ orgMembers: [], direct: [], pending: [] }) },
  )

  type Saved = { emailSent?: boolean }
  const inviteToast = useInviteToast()
  const showInvite = ref(false)
  const inviting = ref(false)
  const inviteError = ref<string | null>(null)

  const INVITE_ROLES = computed(() =>
    (['viewer', 'editor', 'admin'] as const).map((r) => ({
      value: r,
      label: t(`projectMembers.roles.${r}`),
      description: t(`projectMembers.roleDescriptions.${r}`),
    })),
  )

  async function sendInvite(payload: { email: string; role: string }) {
    inviting.value = true
    inviteError.value = null
    try {
      const saved = await $fetch<Saved>(`/api/projects/${props.projectId}/members`, {
        method: 'POST',
        body: { email: payload.email, role: payload.role },
      })
      showInvite.value = false
      await refresh()
      inviteToast(saved, 'inviteSent')
    } catch (err) {
      inviteError.value = serverErrorText(t, err, 'members.inviteError')
    } finally {
      inviting.value = false
    }
  }

  const resendingId = ref<string | null>(null)

  // The invite endpoint is idempotent: re-POSTing a pending invitee's
  // email+role refreshes the expiry and re-sends the mail — that IS resend.
  async function resendInvite(inv: { id: string; email: string; role: ProjectRole }) {
    resendingId.value = inv.id
    try {
      const saved = await $fetch<Saved>(`/api/projects/${props.projectId}/members`, {
        method: 'POST',
        body: { email: inv.email, role: inv.role },
      })
      await refresh()
      inviteToast(saved, 'inviteResent')
    } finally {
      resendingId.value = null
    }
  }

  const cancelTarget = ref<PendingInvitation | null>(null)
  const cancelling = ref(false)

  async function confirmCancel() {
    if (!cancelTarget.value) return
    cancelling.value = true
    try {
      await cancelInvite(cancelTarget.value.id)
      cancelTarget.value = null
    } finally {
      cancelling.value = false
    }
  }

  async function cancelInvite(invitationId: string) {
    await $fetch(`/api/projects/${props.projectId}/invitations/${invitationId}`, {
      method: 'DELETE',
    })
    await refresh()
    toast.success(t('toasts.inviteCancelled'))
  }

  const toast = useToast()
  const pendingRemoveId = ref<string | null>(null)
  const removing = ref(false)

  async function confirmRemoveMember() {
    if (!pendingRemoveId.value) return
    removing.value = true
    try {
      await $fetch(`/api/projects/${props.projectId}/members/${pendingRemoveId.value}`, {
        method: 'DELETE',
      })
      await refresh()
      pendingRemoveId.value = null
      toast.success(t('toasts.memberRemoved'))
    } finally {
      removing.value = false
    }
  }

  // Everyone who can reach the brand, in one list. The billing role gives no
  // access to brands, so those people are not in it.
  const accessRows = computed(() => [
    ...data.value.orgMembers
      .filter((m) => m.role !== 'billing')
      .map((m) => ({
        id: m.id,
        name: m.name || m.email || t('projectMembers.unknown'),
        email: m.email ?? '',
        role: t(`members.roles.${m.role}`),
        via: t('projectMembers.viaTeam'),
        removable: false,
      })),
    ...data.value.direct.map((m) => ({
      id: m.id,
      name: m.name || m.email || t('projectMembers.unknown'),
      email: m.email ?? '',
      role: t(`projectMembers.roles.${m.role}`),
      via: t('projectMembers.viaBrand'),
      removable: true,
    })),
  ])

  function expiryOf(expiresAt: unknown): string {
    const n = daysUntil(expiresAt as string)
    return n < 0 ? t('invite.expired') : t('invite.expiresIn', { n }, n)
  }
</script>

<template>
  <div class="flex flex-col gap-8">
    <section class="flex flex-col gap-4">
      <header class="flex flex-wrap gap-3 justify-between items-center">
        <h2 class="m-0">{{ t('projectMembers.title') }}</h2>
        <GTButton v-if="canManage" @click="showInvite = true">
          {{ t('projectMembers.invite') }}
        </GTButton>
      </header>
      <p class="m-0">{{ t('projectMembers.intro') }}</p>

      <GTTable
        :caption="t('projectMembers.title')"
        :columns="[
          { key: 'name', label: t('members.colMember') },
          { key: 'email', label: t('members.colEmail') },
          { key: 'role', label: t('members.colRole') },
          { key: 'via', label: t('projectMembers.colVia') },
          ...(canManage
            ? [{ key: 'actions', label: t('members.colActions'), labelHidden: true }]
            : []),
        ]"
        :rows="accessRows"
        responsive
        stack-below="lg"
      >
        <template #cell-name="{ row }">
          <span class="person">
            <GTAvatar :name="String(row.name)" size="sm" decorative />
            <span class="person__text">{{ row.name }}</span>
          </span>
        </template>
        <template #cell-email="{ value }"
          ><span class="person__text">{{ value || '–' }}</span></template
        >
        <template #cell-actions="{ row }">
          <GTButton
            v-if="row.removable"
            variant="secondary"
            size="sm"
            @click="pendingRemoveId = String(row.id)"
          >
            {{ t('projectMembers.remove') }}<span class="visually-hidden">, {{ row.name }}</span>
          </GTButton>
        </template>
      </GTTable>
    </section>

    <section v-if="data?.pending?.length" class="flex flex-col gap-4">
      <h2 class="m-0">{{ t('projectMembers.pending') }}</h2>
      <GTTable
        :caption="t('projectMembers.pending')"
        :columns="[
          { key: 'email', label: t('members.colEmail') },
          { key: 'role', label: t('members.colRole') },
          { key: 'expiresAt', label: t('members.colExpires') },
          ...(canManage
            ? [{ key: 'actions', label: t('members.colActions'), labelHidden: true }]
            : []),
        ]"
        :rows="data.pending as unknown as Record<string, unknown>[]"
        responsive
        stack-below="lg"
      >
        <template #cell-email="{ value }"
          ><span class="person__text">{{ value }}</span></template
        >
        <template #cell-role="{ value }">{{ t(`projectMembers.roles.${value}`) }}</template>
        <template #cell-expiresAt="{ value }">{{ expiryOf(value) }}</template>
        <template #cell-actions="{ row }">
          <span class="flex flex-wrap gap-2">
            <GTButton
              variant="secondary"
              size="sm"
              :loading="resendingId === row.id"
              @click="resendInvite(row as unknown as PendingInvitation)"
            >
              {{ t('invite.resend') }}<span class="visually-hidden">, {{ row.email }}</span>
            </GTButton>
            <GTButton
              variant="secondary"
              size="sm"
              @click="cancelTarget = row as unknown as PendingInvitation"
            >
              {{ t('members.cancelInvite') }}<span class="visually-hidden">, {{ row.email }}</span>
            </GTButton>
          </span>
        </template>
      </GTTable>
    </section>

    <InviteMemberModal
      v-model:open="showInvite"
      :title="t('projectMembers.invite')"
      :roles="INVITE_ROLES"
      default-role="editor"
      :loading="inviting"
      :error="inviteError"
      @submit="sendInvite"
    />

    <GTConfirmDialog
      :open="cancelTarget !== null"
      :title="t('members.confirmCancelTitle')"
      :message="t('members.confirmCancelMessage', { email: cancelTarget?.email ?? '' })"
      :confirm-label="t('members.cancelInvite')"
      :cancel-label="t('members.keepInvite')"
      :close-label="t('app.close')"
      destructive
      :loading="cancelling"
      @confirm="confirmCancel"
      @update:open="(v: boolean) => !v && (cancelTarget = null)"
    />

    <GTConfirmDialog
      :open="pendingRemoveId !== null"
      :title="t('projectMembers.removeTitle')"
      :message="t('projectMembers.confirmRemove')"
      :confirm-label="t('projectMembers.remove')"
      :cancel-label="t('app.cancel')"
      :close-label="t('app.close')"
      destructive
      :loading="removing"
      @confirm="confirmRemoveMember"
      @update:open="(v: boolean) => !v && (pendingRemoveId = null)"
    />
  </div>
</template>
