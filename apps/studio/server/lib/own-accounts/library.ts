import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { db } from '../../db'
import { localAccount, localUser } from '../../db/schema'
import { MIN_PASSWORD_LENGTH, readOwnAccountsConfig } from './config'

// The Better Auth library, running inside Studio. It checks passwords and says
// who the person is; Studio opens the session (oidc/sessions.ts).
//
// 🔴 IT HAS NO SESSION STORE, ON PURPOSE. The library keeps session tokens in
// plain text. Studio stores only a hash and re-reads the person on every
// request, so the library's own session is thrown away as it is made.
const forget = {
  get: async () => null,
  set: async () => {},
  delete: async () => {},
  getAndDelete: async () => null,
  increment: async () => 1,
}

function create() {
  const { appUrl, secret } = readOwnAccountsConfig()
  return betterAuth({
    baseURL: appUrl,
    secret,
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: { user: localUser, account: localAccount },
    }),
    secondaryStorage: forget,
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: 128,
    },
    // Studio limits tries itself (sign-in.ts): the library's limit covers only
    // its own HTTP handler, which is not mounted.
    rateLimit: { enabled: false },
    telemetry: { enabled: false },
    logger: { level: 'error' },
  })
}

let instance: ReturnType<typeof create> | undefined

export function accountLibrary() {
  return (instance ??= create())
}
