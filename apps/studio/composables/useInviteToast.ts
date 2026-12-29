/** Says that an invitation was sent, or that it is saved but its e-mail did not go out. */
export function useInviteToast() {
  const toast = useToast()
  const { t } = useI18n()
  return (saved: { emailSent?: boolean } | null, sent: 'inviteSent' | 'inviteResent') =>
    saved?.emailSent === false
      ? toast.warning(t('toasts.inviteNotSent'), { duration: 10000 })
      : toast.success(t(`toasts.${sent}`))
}
