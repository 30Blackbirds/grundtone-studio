import { authMode, readOidcConfig } from '~~/server/lib/oidc/config'
import { readOwnAccountsConfig } from '~~/server/lib/own-accounts/config'

// A missing or invalid sign-in setting refuses to start, rather than answering
// every sign-in with an error. better-auth mode (the default) reads nothing here.
export default defineNitroPlugin(() => {
  const mode = authMode()
  if (mode === 'oidc') readOidcConfig()
  if (mode === 'local') readOwnAccountsConfig()
})
