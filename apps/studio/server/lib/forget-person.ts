import { eq, inArray, isNotNull, lte, ne, or, sql, and } from 'drizzle-orm'
import { REDACTED_EMAIL } from '~~/lib/deleted-person'
import type { Db } from '../db'
import {
  activeVersion,
  appUser,
  apiKey,
  clientMember,
  configVersion,
  emailEvent,
  orgInvitation,
  projectInvitation,
  projectMember,
} from '../db/schema'

// ⚠️ TILFØJ IKKE font_licence_attestation HER — heller ikke "for konsistens".
//
// [jura] 2026-08-04 (§16): bevisregistret for font-licens-erklæringer er
// undtaget efter art. 17(3), og dets levetid hører til FILENS leverance +
// forældelsesfristen — ikke til brugerens konto. Modparten er en tredjepart
// (skriftproducenten), og krænkelsen er vedvarende så længe vi serverer
// filen: "en attestation for en font, vi stadig serverer, skal ikke udløbe,
// fordi den medarbejder der uploadede den, har forladt virksomheden."
//
// Dataminimering håndteres i stedet ved TIDSBEGRÆNSNING, ikke ved redaktion:
// rækken bærer klartekst-e-mail som bevis og slettes HELT når
// servingEndedAt + ATTESTATION_RETENTION_YEARS er passeret (jura §16a).
//
// E-mailen står bevidst i klartekst — jura omgjorde et tidligere hash-krav
// (§16 rev.): en hash kan bekræfte en formodning, men ikke FREMVISE en
// identitet, og efter en art. 17-sletning er userId heller ikke opløseligt.
// Hash + uopløseligt id ville give en række der peger på en identitet ingen
// kan slå op — vi ville have bevaret rækken for bevisværdiens skyld og
// samtidig fjernet netop den. Genopfind ikke den diskussion her.
//
// deleted.post.test.ts pinner at tabellen lades være.
//
// audit_log is left alone too: the privacy policy says that entries stay after
// an account is closed and expire with the rest (audit-retention.ts).

/**
 * Ends a deleted person's access to single clients and brands, and takes their address off
 * what they made. Keys, versions and brands belong to the organisation and stay.
 */
export async function forgetPerson(
  db: Pick<Db, 'delete' | 'update'>,
  userId: string,
): Promise<void> {
  await db.delete(projectMember).where(eq(projectMember.userId, userId))
  await db.delete(clientMember).where(eq(clientMember.userId, userId))
  await db
    .update(apiKey)
    .set({ createdByEmail: REDACTED_EMAIL })
    .where(eq(apiKey.createdBy, userId))
  await db
    .update(configVersion)
    .set({ publishedByEmail: REDACTED_EMAIL })
    .where(eq(configVersion.publishedBy, userId))
  await db
    .update(activeVersion)
    .set({ activatedByEmail: REDACTED_EMAIL })
    .where(eq(activeVersion.activatedBy, userId))
  await db
    .update(projectInvitation)
    .set({ invitedByEmail: REDACTED_EMAIL })
    .where(eq(projectInvitation.invitedBy, userId))
}

/**
 * Removes what was sent to an address its owner gives up: every invitation, or
 * only those that are over, when the person goes on with another address. Someone
 * else may have the address too, with a company account: then it is theirs.
 */
export async function forgetAddress(
  db: Pick<Db, 'delete' | 'select' | 'execute'>,
  userId: string,
  address: string,
  { onlyOver = false } = {},
): Promise<void> {
  const email = address.toLowerCase()
  // Two people with the address who leave at the same time: the last one clears it.
  await db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${email}, 0))`)
  const others = await db
    .select({ id: appUser.id })
    .from(appUser)
    .where(
      and(
        eq(sql`lower(${appUser.email})`, email),
        eq(appUser.emailVerified, true),
        ne(appUser.id, userId),
      ),
    )
    .limit(1)
  if (others.length > 0) return
  const now = new Date()
  await db
    .delete(orgInvitation)
    .where(
      and(
        eq(orgInvitation.email, email),
        onlyOver
          ? or(
              isNotNull(orgInvitation.acceptedAt),
              isNotNull(orgInvitation.revokedAt),
              lte(orgInvitation.expiresAt, now),
            )
          : undefined,
      ),
    )
  await db
    .delete(projectInvitation)
    .where(
      and(
        eq(sql`lower(${projectInvitation.email})`, email),
        onlyOver
          ? or(ne(projectInvitation.status, 'pending'), lte(projectInvitation.expiresAt, now))
          : undefined,
      ),
    )
  // Two plain values, so the index on the column is used.
  await db.delete(emailEvent).where(inArray(emailEvent.recipient, [email, address]))
}
