import { serverErrorText } from '~~/lib/server-errors'

interface Waiting {
  id: string
  email: string
}

/**
 * Sending again and withdrawing, the same for invitations to a team and to one brand. Both
 * say so when they fail, and a withdrawal that failed keeps its question open.
 */
export function usePendingInvitations<T extends Waiting>(calls: {
  resend: (invitation: T) => Promise<{ emailSent?: boolean } | null>
  cancel: (invitation: T) => Promise<unknown>
  refresh: () => Promise<unknown>
}) {
  const { t } = useI18n()
  const toast = useToast()
  const inviteToast = useInviteToast()

  const resendingId = ref<string | null>(null)
  async function resend(invitation: T) {
    resendingId.value = invitation.id
    try {
      inviteToast(await calls.resend(invitation), 'inviteResent')
    } catch (err) {
      toast.error(serverErrorText(t, err, 'invite.resendFailed'), { duration: 10000 })
    }
    await calls.refresh()
    resendingId.value = null
  }

  const cancelTarget = ref<T | null>(null) as Ref<T | null>
  const cancelling = ref(false)
  const cancelError = ref<string | null>(null)
  function askCancel(invitation: T | null) {
    cancelTarget.value = invitation
    cancelError.value = null
  }
  async function confirmCancel() {
    if (!cancelTarget.value) return
    cancelling.value = true
    cancelError.value = null
    try {
      await calls.cancel(cancelTarget.value)
      cancelTarget.value = null
      toast.success(t('toasts.inviteCancelled'))
    } catch (err) {
      cancelError.value = serverErrorText(t, err, 'invite.cancelFailed')
    }
    // Also after a failure: the person may have joined meanwhile.
    await calls.refresh()
    cancelling.value = false
  }

  return { resend, resendingId, cancelTarget, askCancel, confirmCancel, cancelling, cancelError }
}
