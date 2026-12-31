import { and, between, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import { db } from '~~/server/db'
import { apiKey, callCount, keyLoad } from '~~/server/db/schema'
import { showsDraft } from '~~/utils/app-key'
import type { AppKind } from '~~/utils/app-kinds'
import { utcDay, type CallKind } from './call-counts'

// Reads what call-counts.ts has saved, for the dashboard of a team.

export const USAGE_PERIODS = [7, 30, 90] as const
export type UsagePeriod = (typeof USAGE_PERIODS)[number]

export interface UsageSums {
  /** Calls for a theme, a picture or a font. */
  files: number
  /** Calls to the API with a key. */
  api: number
  refused: number
  bytes: number
}

export interface UsageApp {
  id: string
  name: string | null
  /** Null for a key that makes brands: it belongs to the team. */
  brandId: string | null
  keyType: string
  environment: string
  appKind: AppKind | null
  calls: number
  refused: number
  rateLimit: number
  /** The most calls that were let through in any 60 seconds. */
  busiest: number
  /** The last day it asked for more than its limit. */
  limitedOn: string | null
  lastUsedAt: string | null
  stopped: boolean
}

export interface Usage {
  /** Every day of the period, also those without calls. The last one is today, in UTC. */
  days: ({ day: string } & UsageSums)[]
  /** The same number of days just before. */
  before: UsageSums
  files: { kind: Exclude<CallKind, 'api'>; calls: number; bytes: number }[]
  /** How many of the calls for files the CDN answered without asking Studio. */
  answeredByCdn: number
  apps: UsageApp[]
}

export interface UsageScope {
  organizationId: string
  brandIds: string[]
  /** Those whose test keys the reader may see, as an editor. */
  appBrandIds: string[]
  /** Those whose keys the reader may all see, as an admin. */
  adminBrandIds: string[]
  /** Calls with the keys that make brands. */
  teamKeys: 'none' | 'sums' | 'listed'
}

const DAY_MS = 24 * 60 * 60 * 1000
const FILE_KINDS = ['theme', 'font', 'image'] as const
const nothing = (): UsageSums => ({ files: 0, api: 0, refused: 0, bytes: 0 })

export async function readUsage(
  scope: UsageScope,
  period: UsagePeriod,
  now = new Date(),
): Promise<Usage> {
  const dayBack = (n: number) => utcDay(new Date(now.getTime() - n * DAY_MS))
  const [first, last] = [dayBack(period - 1), dayBack(0)]

  const keysOf = (brandIds: string[], team: boolean) =>
    or(
      inArray(apiKey.projectId, brandIds),
      team ? eq(apiKey.organizationId, scope.organizationId) : undefined,
    )
  const counted = inArray(
    callCount.keyId,
    db
      .select({ id: apiKey.id })
      .from(apiKey)
      .where(keysOf(scope.brandIds, scope.teamKeys !== 'none')),
  )
  const listed = keysOf(scope.appBrandIds, scope.teamKeys === 'listed')
  const total = (column: (typeof callCount)['calls' | 'refused' | 'bytes'], only = sql`true`) =>
    sql<number>`coalesce(sum(${column}) filter (where ${only}), 0)`.mapWith(Number)
  const isApi = sql`${callCount.kind} = 'api'`

  const [byDay, byKind, keys] = await Promise.all([
    db
      .select({
        day: callCount.day,
        files: total(callCount.calls, sql`not ${isApi}`),
        api: total(callCount.calls, isApi),
        refused: total(callCount.refused),
        bytes: total(callCount.bytes),
      })
      .from(callCount)
      .where(and(counted, between(callCount.day, dayBack(period * 2 - 1), last)))
      .groupBy(callCount.day),
    db
      .select({
        kind: callCount.kind,
        calls: total(callCount.calls),
        bytes: total(callCount.bytes),
        cdn: total(callCount.calls, sql`${callCount.source} = 'cdn'`),
      })
      .from(callCount)
      .where(and(counted, between(callCount.day, first, last)))
      .groupBy(callCount.kind),
    readApps(listed, first, last),
  ])

  const found = new Map(byDay.map((row) => [row.day, row]))
  const before = nothing()
  for (const row of byDay) {
    if (row.day >= first) continue
    before.files += row.files
    before.api += row.api
    before.refused += row.refused
    before.bytes += row.bytes
  }
  return {
    days: Array.from({ length: period }, (_, i) => {
      const day = dayBack(period - 1 - i)
      return found.get(day) ?? { day, ...nothing() }
    }),
    before,
    files: FILE_KINDS.map((kind) => {
      const row = byKind.find((r) => r.kind === kind)
      return { kind, calls: row?.calls ?? 0, bytes: row?.bytes ?? 0 }
    }),
    answeredByCdn: byKind.reduce((n, row) => n + row.cdn, 0),
    // The rule of the page with keys (key-access.ts).
    apps: keys.filter(
      (key) => !key.brandId || scope.adminBrandIds.includes(key.brandId) || showsDraft(key),
    ),
  }
}

async function readApps(
  which: ReturnType<typeof or>,
  first: string,
  last: string,
): Promise<UsageApp[]> {
  // In each sum as well: without it Postgres adds up the keys of every team.
  const ids = db.select({ id: apiKey.id }).from(apiKey).where(which)
  const calls = db
    .select({
      keyId: callCount.keyId,
      calls: sql<number>`sum(${callCount.calls})`.as('calls'),
      refused: sql<number>`sum(${callCount.refused})`.as('refused'),
    })
    .from(callCount)
    .where(and(inArray(callCount.keyId, ids), between(callCount.day, first, last)))
    .groupBy(callCount.keyId)
    .as('period_calls')
  const load = db
    .select({
      keyId: keyLoad.keyId,
      busiest: sql<number>`max(${keyLoad.busiest})`.as('busiest'),
      limitedOn: sql<string | null>`max(${keyLoad.day}) filter (where ${keyLoad.limited} > 0)`.as(
        'limited_on',
      ),
    })
    .from(keyLoad)
    .where(and(inArray(keyLoad.keyId, ids), between(keyLoad.day, first, last)))
    .groupBy(keyLoad.keyId)
    .as('period_load')

  const rows = await db
    .select({
      id: apiKey.id,
      name: apiKey.name,
      brandId: apiKey.projectId,
      keyType: apiKey.keyType,
      environment: apiKey.environment,
      appKind: apiKey.appKind,
      rateLimit: apiKey.rateLimit,
      lastUsedAt: apiKey.lastUsedAt,
      revokedAt: apiKey.revokedAt,
      calls: sql<number>`coalesce(${calls.calls}, 0)`.mapWith(Number),
      refused: sql<number>`coalesce(${calls.refused}, 0)`.mapWith(Number),
      busiest: sql<number>`coalesce(${load.busiest}, 0)`.mapWith(Number),
      limitedOn: load.limitedOn,
    })
    .from(apiKey)
    .leftJoin(calls, eq(calls.keyId, apiKey.id))
    .leftJoin(load, eq(load.keyId, apiKey.id))
    // A stopped key is shown while the period still has calls with it.
    .where(and(which, or(isNull(apiKey.revokedAt), sql`${calls.calls} > 0`)))
    .orderBy(sql`coalesce(${calls.calls}, 0) desc`, apiKey.createdAt)
  return rows.map(({ revokedAt, lastUsedAt, ...row }) => ({
    ...row,
    lastUsedAt: lastUsedAt?.toISOString() ?? null,
    stopped: revokedAt !== null,
  }))
}
