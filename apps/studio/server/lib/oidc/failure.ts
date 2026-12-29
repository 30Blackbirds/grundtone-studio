import type { H3Event } from 'h3'
import { sendRedirect } from 'h3'
import type { CompanyFailure } from '~~/lib/company-sign-in'
import { failureReason } from '../own-accounts/http'
import { isSafeNext } from './config'
import { OidcLoginError } from './flow'

/** The detail of an error answer comes from outside, so only a plain code is logged. */
const LOGGABLE = /^[\w.-]{1,64}$/

function shown(err: unknown): CompanyFailure {
  if (!(err instanceof OidcLoginError)) return 'unavailable'
  switch (err.code) {
    case 'disabled':
    case 'jit_off':
    case 'domain_not_allowed':
      return 'not_allowed'
    case 'state_mismatch':
    case 'login_expired_or_used':
      return 'expired'
    case 'idp_error':
      return err.detail === 'access_denied' ? 'cancelled' : 'unavailable'
    default:
      return 'unavailable'
  }
}

/**
 * Back to the sign-in page, which says in plain words what the person can do.
 * The exact reason is only logged. A failed query carries its values, here the
 * ID token, so of an unexpected error only the kind is logged.
 */
export function sendCompanyFailure(event: H3Event, err: unknown, next?: unknown) {
  const goingTo = next ?? (err instanceof OidcLoginError ? err.next : undefined)
  const reason =
    err instanceof OidcLoginError
      ? `${err.code}${err.detail ? ` (${LOGGABLE.test(err.detail) ? err.detail : 'other'})` : ''}`
      : failureReason(err)
  console.warn(`[oidc] sign-in failed: ${reason}`)
  const query = new URLSearchParams({ company: shown(err) })
  if (typeof goingTo === 'string' && goingTo !== '/' && isSafeNext(goingTo))
    query.set('redirect', goingTo)
  return sendRedirect(event, `/login?${query}`, 302)
}
