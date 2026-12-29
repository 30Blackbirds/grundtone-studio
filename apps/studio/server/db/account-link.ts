// Operator command: make a one-time link for a person in AUTH_MODE=local.
//
//   pnpm --filter @grundtone-studio/studio account:link -- --email <address> --for password
//
// --for: `password` (choose a new one, 1 hour), `confirm` (confirm the address,
// 24 hours), `sign-in` (10 minutes), `invitation` (someone with an open
// invitation chooses a password within 1 hour, signs in and accepts; the account
// is made if there is none) or `company-invitation` (the page of the invitation, for
// someone who signs in with a company account; no account is made). The link is printed once and lets whoever
// has it into the account: give it to the person themselves, over a safe channel.
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { readOwnAccountsConfig } from '../lib/own-accounts/config'
import {
  isOperatorPurpose,
  makeOperatorLink,
  OperatorLinkError,
} from '../lib/own-accounts/operator-link'
import * as schema from './schema'

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i > -1 ? process.argv[i + 1] : undefined
}

const url = process.env.DATABASE_URL
if (!url) throw new Error('DATABASE_URL is not set')
const email = flag('email')
const purpose = flag('for')
if (!email || !isOperatorPurpose(purpose)) {
  console.error(
    'usage: account-link --email <address> --for (password | confirm | sign-in | invitation | company-invitation)',
  )
  process.exit(2)
}

const { appUrl } = readOwnAccountsConfig()
const client = postgres(url, { max: 1, prepare: false })
try {
  const db = drizzle(client, { schema, casing: 'snake_case' }) as unknown as Parameters<
    typeof makeOperatorLink
  >[0]
  console.log(await makeOperatorLink(db, appUrl, { email, purpose }))
} catch (err) {
  if (!(err instanceof OperatorLinkError)) throw err
  console.error(err.message)
  process.exitCode = 1
} finally {
  await client.end()
}
