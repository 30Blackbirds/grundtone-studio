// Operator command: what the change to three roles will do to each person. Run it with the
// new version BEFORE that version starts for the first time, because starting makes the
// change. It changes nothing, and prints ids, no names or addresses.
//
//   pnpm --filter @grundtone-studio/studio roles:preview
import postgres from 'postgres'
import { previewRoles } from '../lib/roles-preview'

const url = process.env.DATABASE_URL
if (!url) throw new Error('DATABASE_URL is not set')

const client = postgres(url, { max: 1, prepare: false })
try {
  const { people, invitations, brandAdmins, withoutOwner } = await previewRoles(client)
  let org = ''
  for (const p of people) {
    if (p.organizationId !== org) console.log(`\nteam ${(org = p.organizationId)}`)
    const effects = [p.gains && `+ ${p.gains}`, p.loses && `- ${p.loses}`].filter(Boolean)
    console.log(`  ${p.userId}: ${p.from} -> ${p.to}${effects.map((e) => `\n      ${e}`).join('')}`)
  }
  if (withoutOwner.length)
    console.log(
      `\nNobody will own these teams. Make an owner with bootstrap:owner:\n  ${withoutOwner.join('\n  ')}`,
    )
  const gaining = people.filter((p) => p.gains).length
  console.log(
    people.length || invitations || brandAdmins
      ? `\n${people.length} people get a new role, and ${gaining} of them can do more than before. ${invitations} open invitations and ${brandAdmins} admins of a single brand (now its owners) change too. Nothing is changed yet.`
      : 'Nothing will change: everyone has one of the three roles already.',
  )
} finally {
  await client.end()
}
