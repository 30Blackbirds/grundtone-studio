import { email, mailConfigured, mailErrorCode, type SendEmailArgs } from './email'
import { authMode } from './oidc/config'

/**
 * Sends the e-mail about an invitation that is already saved. False when it did
 * not go out, so the page can say so instead of failing: sending again is enough.
 */
export async function sendInvitation(message: SendEmailArgs): Promise<boolean> {
  // Without a mail server `email` writes to the log. Here the link would let
  // whoever reads the log ask for an account, so the operator makes one instead.
  if (authMode() === 'local' && !mailConfigured()) return false
  try {
    await email.send(message)
    return true
  } catch (err) {
    console.error('[email] an invitation was not sent:', mailErrorCode(err))
    return false
  }
}
