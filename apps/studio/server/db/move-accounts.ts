// Operator command: move people, passwords, organisations and roles from a separate
// Better Auth service into Studio, before changing to AUTH_MODE=local.
//
//   OLD_AUTH_DATABASE_URL=postgres://… pnpm --filter @grundtone-studio/studio move:accounts --dry-run
//
// The old database is only read. Everything is moved or nothing is; --dry-run does the
// same work and takes it back. It can run again: people and organisations Studio has
// already are left as they are. It prints counts and ids, no names or addresses.
// See docs/design/own-accounts.md.
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { moveAccounts, MoveAccountsError, readOldAccounts } from '../lib/own-accounts/move-accounts'
import * as schema from './schema'

const url = process.env.DATABASE_URL
const oldUrl = process.env.OLD_AUTH_DATABASE_URL
if (!url) throw new Error('DATABASE_URL is not set')
if (!oldUrl) throw new Error('OLD_AUTH_DATABASE_URL is not set')
const unknown = process.argv.slice(2).filter((arg) => arg !== '--dry-run' && arg !== '--')
if (unknown.length) {
  console.error('usage: move:accounts [--dry-run]')
  process.exit(2)
}
const dryRun = process.argv.includes('--dry-run')

const old = postgres(oldUrl, { max: 1, prepare: false })
const client = postgres(url, { max: 1, prepare: false })
try {
  const db = drizzle(client, { schema, casing: 'snake_case' }) as unknown as Parameters<
    typeof moveAccounts
  >[0]
  const r = await moveAccounts(db, await readOldAccounts(old), { dryRun })
  console.log(
    [
      dryRun ? 'Dry run: nothing was saved. This would be moved:' : 'Moved:',
      `  people          ${r.people} (${r.passwords} with their password)`,
      `  organisations   ${r.organizations}`,
      `  roles           ${r.members}`,
      `  invitations     ${r.invitations}`,
      `Left as they are: ${r.alreadyHere.people} people and ${r.alreadyHere.organizations} organisations that are in Studio already.`,
    ].join('\n'),
  )
  if (r.needPassword.length)
    console.log(
      `These ${r.needPassword.length} have no password to move. They ask for a link on the sign-in page, or you make one with account:link --for password:\n  ${r.needPassword.join('\n  ')}`,
    )
  if (r.withoutOwner.length)
    console.log(
      `These ${r.withoutOwner.length} organisations have no owner. Make one with bootstrap:owner:\n  ${r.withoutOwner.join('\n  ')}`,
    )
} catch (err) {
  if (!(err instanceof MoveAccountsError)) throw err
  console.error(err.message)
  process.exitCode = 1
} finally {
  await old.end()
  await client.end()
}
