import { createError, type H3Event } from 'h3'
import type { z } from 'zod'
import type { AuthActor } from '../middleware/auth'
import { lookupOrgBySlug, type FullOrg } from './org-lookup'
import { canCreateProjects, canManageBilling } from '../../lib/org-role'

// Den fælles preamble for de org-scopede endepunkter: auth → validér input →
// slå org op → autorisér. Fem handlere skrev den ordret af hinanden, og
// SonarQubes "Duplicated Lines (%) on New Code" tæller dubletter i ÆNDREDE
// filer — så boilerplate fra 2026 gjorde gaten rød for den der rørte ét
// endepunkt i dag.
//
// 🔴 DELT I TO, ikke samlet i én. Checkout skal nå sit purchasable-tjek
// MELLEM parse og org-opslag; ville helperen gøre begge dele i ét kald,
// rykkede det tjek bagom opslaget, og en ukendt org + ikke-købbar plan
// skiftede svar fra 400 til 404. Rækkefølgen af fejl er observerbar adfærd,
// og en ekstraktion må ikke ændre den.

export interface AuthedRequest<T> {
  actor: AuthActor
  data: T
}

/**
 * 401 uden verificeret actor, 400 når input ikke matcher skemaet.
 *
 * Input sendes ind frem for at blive læst herinde, fordi kilden varierer:
 * `await readBody(event)` for POST, `getQuery(event)` for GET. At lade
 * helperen vælge ville kræve et flag, der kun findes for at skjule at
 * kalderen allerede ved svaret.
 */
export function requireAuthedRequest<S extends z.ZodType>(
  event: H3Event,
  schema: S,
  input: unknown,
): AuthedRequest<z.infer<S>> {
  const actor = event.context.auth
  if (!actor) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })

  const parsed = schema.safeParse(input)
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message })
  }

  return { actor, data: parsed.data }
}

/**
 * Hvor meget org-opslaget alene beviser — og hvad der derfor skal tjekkes
 * oveni. De tre er bevidst navngivet efter påstanden, ikke efter kaldestedet:
 *
 * · `lookup-only`  opslaget ER gaten. Auth-servicen scoper det til kalderens
 *                  medlemskaber, så et svar beviser medlemskab. Kun til
 *                  handlinger uden egen risiko ud over selve medlemskabet.
 * · `editor`       kalderen skal desuden stå som redaktør eller ejer i den
 *                  opløste medlemsliste.
 * · `billing`      kalderen skal stå som ejer.
 *
 * Den, der kun har adgang til en kunde eller et brand, er ikke medlem af teamet
 * og får det samme svar som for et team, der ikke findes, uanset gate.
 */
export type OrgGate = 'lookup-only' | 'editor' | 'billing'

export async function requireOrg(
  event: H3Event,
  actor: AuthActor,
  organizationSlug: string,
  gate: OrgGate,
): Promise<FullOrg> {
  const org = await lookupOrgBySlug(event, organizationSlug)
  if (!org || org.reachOnly) {
    throw createError({ statusCode: 404, statusMessage: 'Organization not found' })
  }
  if (gate === 'lookup-only') return org

  // 🔴 SIK-003: uden en medlemsliste ved vi ikke, hvad kalderen er, og så er svaret nej.
  const role = org.members?.find((m) => m.userId === actor.sub)?.role ?? null
  if (!role) {
    throw createError({ statusCode: 403, statusMessage: 'Not a member of this organization' })
  }
  const may = gate === 'editor' ? canCreateProjects : canManageBilling
  if (!may(role)) {
    throw createError({
      statusCode: 403,
      statusMessage: `Requires the role ${gate === 'editor' ? 'editor' : 'owner'} in the team`,
      data: { code: 'org_role_rule' },
    })
  }
  return org
}
