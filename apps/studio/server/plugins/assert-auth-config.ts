import { authMode, readCompanyConfig, usesServiceByDefault } from '~~/server/lib/oidc/config'
import { readOwnAccountsConfig } from '~~/server/lib/own-accounts/config'

// A missing or invalid sign-in setting refuses to start, rather than answering
// every sign-in with an error. better-auth mode reads nothing here.
export default defineNitroPlugin(() => {
  if (authMode() === 'local') readOwnAccountsConfig()
  readCompanyConfig()
  if (usesServiceByDefault())
    console.warn(
      '[auth] AUTH_MODE is not set. AUTH_ISSUER is, so people sign in at that service. Set AUTH_MODE=better-auth to keep it, or move the accounts into Studio: see README, "Moving accounts into Studio".',
    )
})
