import type { SignUp } from '~~/lib/sign-up'
import { authMode, hasCompanySignIn, type AuthMode } from '~~/server/lib/oidc/config'
import { mailConfigured } from '~~/server/lib/email'
import { orgCreationPolicy } from '~~/server/lib/org-membership-local'
import { signUpPolicy } from '~~/server/lib/own-accounts/config'
import { featureEnabled } from '~~/server/lib/features'

// Which optional surfaces this deployment has, so the UI hides what the server
// would refuse anyway. Only a convenience: a layer's routes enforce their own
// switch, so a stale answer here can show a link that 404s, never open a route
// that is off.

defineRouteMeta({
  openAPI: {
    summary: 'Which optional features this deployment has enabled.',
    description:
      'Public and cheap: no auth, no DB. `billing` is true only when a layer registered a billing surface and switched it on; `authMode` is `better-auth`, `oidc` or `local`; `companySignIn` is true when people can sign in with a company account; `emailLinks` is true when people can sign in or choose a new password by e-mail; `signUp` is `open`, `invite` (only with an invitation) or `closed`; `createOrganizations` is true when anyone signed in can create an organization. The UI uses them to hide what this deployment does not have.',
    tags: ['System'],
  },
})

function signUpFor(mode: AuthMode, canMail: boolean): SignUp {
  if (mode === 'oidc') return 'closed'
  if (mode === 'better-auth') return 'open'
  // A new account waits for a link by e-mail.
  return canMail ? signUpPolicy() : 'closed'
}

export default defineEventHandler(() => {
  const mode = authMode()
  const canMail = mailConfigured()
  return {
    billing: featureEnabled('billing'),
    authMode: mode,
    companySignIn: hasCompanySignIn(),
    emailLinks: mode !== 'local' || canMail,
    signUp: signUpFor(mode, canMail),
    createOrganizations: mode === 'better-auth' || orgCreationPolicy() === 'users',
  }
})
