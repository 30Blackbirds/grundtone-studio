<script setup lang="ts">
  import { serverErrorText } from '~~/lib/server-errors'
  import { organization } from '~~/lib/auth-client'
  import { orgWrites } from '~~/lib/org-writes'
  import { ASSIGNABLE_ORG_ROLES } from '~~/composables/useOrgRoles'
  import { daysUntil } from '~~/utils/invite-expiry'
  import { dayOnly } from '~~/utils/relative-time'

  definePageMeta({ layout: 'app' })

  const { t } = useI18n()
  const route = useRoute()
  const slug = computed(() => route.params.slug as string)

  const { activeOrg, canManageOrgMembers } = useOrgContext()

  // Inviting as owner is not offered: ownership moves in a flow of its own.
  const ASSIGNABLE_ROLES = ASSIGNABLE_ORG_ROLES.map((value) => ({
    value,
    label: t(`members.roles.${value}`),
    description: t(`members.roleDescriptions.${value}`),
  }))

  const { data: members } = await useAsyncData(
    () => `members-${slug.value}`,
    async () => {
      if (!activeOrg.value?.id) return []
      const res = await organization.listMembers({
        query: { organizationId: activeOrg.value.id },
        fetchOptions: { headers: useRequestHeaders(['cookie']) as HeadersInit },
      })
      return res.data?.members ?? []
    },
    { default: () => [], watch: [activeOrg] },
  )

  const { data: pendingInvitations, refresh: refreshInvitations } = await useAsyncData(
    () => `invitations-${slug.value}`,
    async () => {
      if (!activeOrg.value?.id) return []
      const res = await organization.listInvitations({
        query: { organizationId: activeOrg.value.id },
        fetchOptions: { headers: useRequestHeaders(['cookie']) as HeadersInit },
      })
      return (res.data ?? []).filter((i) => i.status === 'pending')
    },
    { default: () => [], watch: [activeOrg] },
  )

  const toast = useToast()
  const inviteToast = useInviteToast()
  const showInvite = ref(false)
  const inviting = ref(false)
  const inviteError = ref<string | null>(null)

  async function sendInvite(payload: { email: string; role: string }) {
    if (!activeOrg.value?.id) return
    inviting.value = true
    inviteError.value = null
    const res = await orgWrites.inviteMember(activeOrg.value.id, {
      email: payload.email,
      role: payload.role,
    })
    inviting.value = false
    if (res.error) {
      inviteError.value = serverErrorText(t, res.error, 'members.inviteError')
      return
    }
    showInvite.value = false
    inviteToast(res.data, 'inviteSent')
    await refreshInvitations()
  }

  const resendingId = ref<string | null>(null)

  // Better Auth re-sends an existing pending invitation when `resend` is set
  // (same email+org) instead of erroring on the duplicate.
  async function resendInvite(inv: { id: string; email: string; role: string }) {
    if (!activeOrg.value?.id) return
    resendingId.value = inv.id
    try {
      const res = await orgWrites.inviteMember(activeOrg.value.id, {
        email: inv.email,
        role: inv.role,
        resend: true,
      })
      if (!res.error) inviteToast(res.data, 'inviteResent')
      await refreshInvitations()
    } finally {
      resendingId.value = null
    }
  }

  async function cancelInvite(invitationId: string) {
    await organization.cancelInvitation({ invitationId })
    await refreshInvitations()
    toast.success(t('toasts.inviteCancelled'))
  }

  const { locale } = useI18n()
  const dateOf = (value: unknown): string =>
    value ? dayOnly(new Date(value as string), locale.value) : '–'

  // Rows for GTTable. The component takes plain records and renders a
  // `cell-<key>` slot per column, so the objects carry only what the cells read.
  const memberRows = computed(() =>
    (members.value ?? []).map((m) => ({
      id: m.id,
      name: m.user?.name || m.user?.email || '',
      email: m.user?.email ?? '',
      role: m.role,
      added: dateOf((m as { createdAt?: unknown }).createdAt),
    })),
  )

  const inviteRows = computed(() =>
    (pendingInvitations.value ?? []).map((inv) => ({
      id: inv.id,
      email: inv.email,
      role: inv.role,
      invited: dateOf((inv as { createdAt?: unknown }).createdAt),
      expiresAt: inv.expiresAt,
    })),
  )

  function expiryOf(expiresAt: unknown): string {
    const n = daysUntil(expiresAt as string)
    return n < 0 ? t('invite.expired') : t('invite.expiresIn', { n }, n)
  }

  const cancelTarget = ref<{ id: string; email: string } | null>(null)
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
</script>

<template>
  <section class="p-6 flex flex-col gap-8">
    <GTPageHeader :title="t('members.title')" :description="t('members.intro')">
      <GTButton v-if="canManageOrgMembers" @click="showInvite = true">
        {{ t('members.invite') }}
      </GTButton>
    </GTPageHeader>

    <GTTable
      :caption="t('members.active')"
      :columns="[
        { key: 'name', label: t('members.colMember') },
        { key: 'email', label: t('members.colEmail') },
        { key: 'role', label: t('members.colRole') },
        { key: 'added', label: t('members.colAdded') },
        ...(canManageOrgMembers
          ? [{ key: 'actions', label: t('members.colActions'), labelHidden: true }]
          : []),
      ]"
      :rows="memberRows"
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
        ><span class="person__text">{{ value }}</span></template
      >
      <template #cell-role="{ value }">{{ t(`members.roles.${value}`) }}</template>
      <template #cell-actions="{ row }">
        <NuxtLink :to="`/orgs/${slug}/members/${row.id}`">
          {{ t('members.manage') }}<span class="visually-hidden">, {{ row.name }}</span>
        </NuxtLink>
      </template>
    </GTTable>

    <section v-if="inviteRows.length" class="flex flex-col gap-4">
      <h2 class="m-0">{{ t('members.pending') }}</h2>
      <GTTable
        :caption="t('members.pending')"
        :columns="[
          { key: 'email', label: t('members.colEmail') },
          { key: 'role', label: t('members.colRole') },
          { key: 'invited', label: t('members.colInvited') },
          { key: 'expiresAt', label: t('members.colExpires') },
          ...(canManageOrgMembers
            ? [{ key: 'actions', label: t('members.colActions'), labelHidden: true }]
            : []),
        ]"
        :rows="inviteRows"
        responsive
        stack-below="lg"
      >
        <template #cell-email="{ value }"
          ><span class="person__text">{{ value }}</span></template
        >
        <template #cell-role="{ value }">{{ t(`members.roles.${value}`) }}</template>
        <template #cell-expiresAt="{ value }">{{ expiryOf(value) }}</template>
        <template #cell-actions="{ row }">
          <span class="flex flex-wrap gap-2">
            <GTButton
              variant="secondary"
              size="sm"
              :loading="resendingId === row.id"
              @click="
                resendInvite({
                  id: String(row.id),
                  email: String(row.email),
                  role: String(row.role),
                })
              "
            >
              {{ t('invite.resend') }}<span class="visually-hidden">, {{ row.email }}</span>
            </GTButton>
            <GTButton
              variant="secondary"
              size="sm"
              @click="cancelTarget = { id: String(row.id), email: String(row.email) }"
            >
              {{ t('members.cancelInvite') }}<span class="visually-hidden">, {{ row.email }}</span>
            </GTButton>
          </span>
        </template>
      </GTTable>
    </section>

    <InviteMemberModal
      v-model:open="showInvite"
      :title="t('members.invite')"
      :roles="ASSIGNABLE_ROLES"
      default-role="member"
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
  </section>
</template>
