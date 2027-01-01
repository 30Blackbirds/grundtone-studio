import { randomUUID } from 'node:crypto'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import { previewRoles, type RolesPreview } from '~~/server/lib/roles-preview'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// The change from five roles to three (migration 0034), on a database of its own that is
// first built as it was before.

const url = process.env.DATABASE_URL
const FOLDER = 'server/db/migrations'
const BEFORE = 34

describe.skipIf(!url)('three roles', () => {
  const name = `three_roles_${randomUUID().replaceAll('-', '')}`
  const folder = mkdtempSync(join(tmpdir(), 'migrations-'))
  const [org, brand, alone] = [randomUUID(), randomUUID(), randomUUID()]
  let admin: postgres.Sql
  let sql: postgres.Sql
  let preview: RolesPreview

  beforeAll(async () => {
    admin = postgres(url!, { max: 1 })
    await admin.unsafe(`CREATE DATABASE ${name}`)
    const own = new URL(url!)
    own.pathname = `/${name}`
    sql = postgres(own.href, { max: 1, prepare: false, onnotice: () => {} })

    cpSync(FOLDER, folder, { recursive: true })
    const journal = join(folder, 'meta/_journal.json')
    const all = JSON.parse(readFileSync(journal, 'utf8'))
    const before = { ...all, entries: all.entries.filter((e: { idx: number }) => e.idx < BEFORE) }
    writeFileSync(journal, JSON.stringify(before))
    await migrate(drizzle(sql), { migrationsFolder: folder })

    for (const role of ['owner', 'manager', 'admin', 'member', 'billing']) {
      await sql`insert into org_member (organization_id, user_id, role) values (${org}, ${role}, ${role})`
    }
    await sql`insert into project (id, organization_id, name, slug) values (${brand}, ${org}, 'Shop', 'shop')`
    for (const role of ['admin', 'editor', 'viewer']) {
      await sql`insert into project_member (project_id, user_id, role, invited_by) values (${brand}, ${role}, ${role}, 'x')`
    }
    await sql`insert into organization (id, name, slug) values (${org}, 'Team', 'team')`
    await sql`insert into org_invitation (organization_id, email, role, token_hash, expires_at)
      values (${org}, 'kim@example.com', 'manager', 'open', now() + interval '1 day'),
             (${org}, 'kim@example.com', 'manager', 'over', now() - interval '1 day')`
    // Managers by company sign-in: one in the team above, one who was alone in a team.
    await sql`insert into organization (id, name, slug) values (${alone}, 'Alone', 'alone')`
    for (const [team, id] of [
      [org, 'sign-in'],
      [alone, 'sign-in-alone'],
    ] as const) {
      await sql`insert into app_user (id) values (${id})`
      await sql`insert into org_member (organization_id, user_id, role) values (${team}, ${id}, 'manager')`
      await sql`insert into org_member_claim (organization_id, user_id) values (${team}, ${id})`
    }
    preview = await previewRoles(sql)
    await migrate(drizzle(sql), { migrationsFolder: FOLDER })
  }, 60_000)

  afterAll(async () => {
    await sql?.end()
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${name}`)
    await admin?.end()
    rmSync(folder, { recursive: true, force: true })
  }, 60_000)

  it('gives everyone in the team one of the three', async () => {
    const rows = await sql`select user_id, role from org_member`
    expect(Object.fromEntries(rows.map((r) => [r.user_id, r.role]))).toEqual({
      owner: 'owner',
      manager: 'owner',
      admin: 'editor',
      member: 'viewer',
      billing: 'viewer',
      // A sign-in never makes an owner, and could not take it back.
      'sign-in': 'editor',
      'sign-in-alone': 'editor',
    })
  })

  it('was foretold by the preview, with who can do more than before', async () => {
    const rows = await sql`select user_id, role from org_member where user_id <> 'owner'`
    expect(Object.fromEntries(preview.people.map((p) => [p.userId, p.to]))).toEqual(
      Object.fromEntries(rows.map((r) => [r.user_id, r.role])),
    )
    expect(preview.people.filter((p) => p.gains).map((p) => p.userId)).toEqual([
      'admin',
      'billing',
      'manager',
    ])
    expect(preview).toMatchObject({ invitations: 1, brandAdmins: 1, withoutOwner: [alone] })
    expect(preview.people.find((p) => p.userId === 'sign-in')).toMatchObject({
      from: 'manager by sign-in',
      gains: null,
      loses: expect.any(String),
    })
    expect(await previewRoles(sql)).toEqual({
      people: [],
      invitations: 0,
      brandAdmins: 0,
      withoutOwner: [],
    })
  })

  it('makes an admin of a brand its owner, and changes nobody else there', async () => {
    const rows = await sql`select user_id, role from project_member`
    expect(Object.fromEntries(rows.map((r) => [r.user_id, r.role]))).toEqual({
      admin: 'owner',
      editor: 'editor',
      viewer: 'viewer',
    })
  })

  it('writes each change in the activity, and none for a role that is the same', async () => {
    const rows = await sql`select action, target_id, before, after, actor_user_id from audit_log`
    expect(rows).toHaveLength(7)
    expect(rows).toContainEqual(
      expect.objectContaining({
        target_id: 'sign-in',
        before: { role: 'manager' },
        after: { role: 'editor', reason: 'three_roles' },
      }),
    )
    expect(rows.every((r) => r.actor_user_id === null && r.after.reason === 'three_roles')).toBe(
      true,
    )
    expect(rows).toContainEqual(
      expect.objectContaining({
        target_id: 'billing',
        before: { role: 'billing' },
        after: { role: 'viewer', reason: 'three_roles' },
      }),
    )
  })

  it('takes no old name after it', async () => {
    await expect(
      sql`insert into org_member (organization_id, user_id, role) values (${org}, 'late', 'manager')`,
    ).rejects.toThrow('org_member_role_known')
  })
})
