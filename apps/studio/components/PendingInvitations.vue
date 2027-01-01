<script setup lang="ts">
  import { daysUntil } from '~~/utils/invite-expiry'
  import { dayOnly } from '~~/utils/relative-time'
  import type { Role } from '~~/utils/roles'

  export interface PendingInvitation {
    id: string
    email: string
    role: Role
    createdAt?: string
    expiresAt: string
    clientIds?: string[] | null
    projectIds?: string[] | null
    clients?: string[]
    brands?: string[]
  }

  const props = defineProps<{
    invitations: PendingInvitation[]
    /** Says what each is for. Left out on the page of one brand. */
    showReach?: boolean
    resend: (invitation: PendingInvitation) => Promise<{ emailSent?: boolean } | null>
    cancel: (invitation: PendingInvitation) => Promise<unknown>
    refresh: () => Promise<unknown>
  }>()

  const { t, locale } = useI18n()
  const {
    resend: sendAgain,
    resendingId,
    cancelTarget,
    askCancel,
    confirmCancel,
    cancelling,
    cancelError,
  } = usePendingInvitations<PendingInvitation>(props)

  const rows = computed(() =>
    props.invitations.map((invitation) => {
      const days = daysUntil(invitation.expiresAt)
      return {
        id: invitation.id,
        email: invitation.email,
        role: t(`members.roles.${invitation.role}`),
        reach: [...(invitation.clients ?? []), ...(invitation.brands ?? [])],
        invited: invitation.createdAt ? dayOnly(new Date(invitation.createdAt), locale.value) : '–',
        expires: days < 0 ? t('invite.expired') : t('invite.expiresIn', { n: days }, days),
        invitation,
      }
    }),
  )
  const of = (row: unknown) => (row as { invitation: PendingInvitation }).invitation
</script>

<template>
  <section class="flex flex-col gap-4">
    <h2 class="m-0">{{ t('members.pending') }}</h2>
    <GTTable
      :caption="t('members.pending')"
      :columns="[
        { key: 'email', label: t('members.colEmail') },
        { key: 'role', label: t('members.colRole') },
        ...(showReach ? [{ key: 'reach', label: t('members.colReach') }] : []),
        { key: 'invited', label: t('members.colInvited') },
        { key: 'expires', label: t('members.colExpires') },
        { key: 'actions', label: t('members.colActions'), labelHidden: true },
      ]"
      :rows="rows"
      responsive
      stack-below="lg"
    >
      <template #cell-email="{ value }"
        ><span class="person__text">{{ value }}</span></template
      >
      <template #cell-reach="{ value }"
        ><span class="person__text">{{
          (value as string[]).join(', ') || t('members.wholeTeam')
        }}</span></template
      >
      <template #cell-actions="{ row }">
        <span class="flex flex-wrap gap-2">
          <GTButton
            variant="secondary"
            size="sm"
            :loading="resendingId === row.id"
            @click="sendAgain(of(row))"
          >
            {{ t('invite.resend') }}<span class="visually-hidden">, {{ row.email }}</span>
          </GTButton>
          <GTButton variant="secondary" size="sm" @click="askCancel(of(row))">
            {{ t('members.cancelInvite') }}<span class="visually-hidden">, {{ row.email }}</span>
          </GTButton>
        </span>
      </template>
    </GTTable>

    <GTConfirmDialog
      :open="cancelTarget !== null"
      :title="t('members.confirmCancelTitle')"
      :confirm-label="t('members.cancelInvite')"
      :cancel-label="t('members.keepInvite')"
      :close-label="t('app.close')"
      destructive
      :loading="cancelling"
      @confirm="confirmCancel"
      @update:open="(v: boolean) => !v && askCancel(null)"
    >
      <p class="m-0">
        {{ t('members.confirmCancelMessage', { email: cancelTarget?.email ?? '' }) }}
      </p>
      <GTAlert v-if="cancelError" variant="error" :heading="cancelError" class="mt-3" />
    </GTConfirmDialog>
  </section>
</template>
