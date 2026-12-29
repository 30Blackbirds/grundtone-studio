// Codes Studio's own accounts answer with (server/lib/own-accounts/). The texts
// are `auth.login.errors.<code>`; the server's own text is never shown.
export const OWN_ACCOUNT_ERRORS = [
  'invalid_credentials',
  'email_unverified',
  'account_disabled',
  'too_many_attempts',
  'unavailable',
  'mail_unavailable',
  'link_invalid',
  'link_expired',
  'link_wrong_account',
  'password_too_short',
  'sign_up_closed',
  'sign_up_other_address',
  'wrong_password',
  'same_email',
  'last_owner',
  'company_account',
] as const

export type OwnAccountError = (typeof OWN_ACCOUNT_ERRORS)[number]

/** What to show for an auth client error: Studio's own text, else the service's, else `fallback`. */
export function authErrorText(
  t: (key: string) => string,
  error: { message?: string },
  fallback: string,
): string {
  const own = ownAccountError(error)
  return own ? t(`auth.login.errors.${own}`) : (error.message ?? t(fallback))
}

/** The code in an auth client error, or null when it is not one of Studio's own. */
export function ownAccountError(error: unknown): OwnAccountError | null {
  const code = (error as { data?: { code?: string } } | null)?.data?.code
  return OWN_ACCOUNT_ERRORS.find((known) => known === code) ?? null
}
