/**
 * The text for an invitation that could not be answered. The server's own words
 * are never shown. A used, old, cancelled or unknown invitation, and one sent to
 * another address, look the same to the server on purpose, so one text covers them.
 */
export function invitationErrorKey(failure: { status?: number; code?: string }): string {
  if (failure.code === 'email_unverified') return 'invitation.errors.unverified'
  if (failure.status === 401) return 'invitation.signInRequired'
  if ([403, 404, 409, 410].includes(failure.status ?? 0)) return 'invitation.errors.invalid'
  return 'invitation.acceptError'
}

/** The same for an error thrown by `$fetch`. */
export function thrownInvitationErrorKey(err: unknown): string {
  const e = err as { statusCode?: number; data?: { data?: { code?: string } } } | null
  return invitationErrorKey({ status: e?.statusCode, code: e?.data?.data?.code })
}
