import { describe, expect, it } from 'vitest'
import { isBrandPart, isCurrentNavItem, mainNav } from './main-nav'

const ids = (ctx: Parameters<typeof mainNav>[0]) => mainNav(ctx).map((i) => i.id)
const owner = { slug: 'acme', isMember: true, canViewProjects: true, canManageOrgMembers: true }

describe('mainNav', () => {
  it('shows an owner all five sections', () => {
    expect(ids(owner)).toEqual(['dashboard', 'brands', 'people', 'activity', 'settings'])
  })

  it('hides activity and settings from a member who may not manage the team', () => {
    expect(ids({ ...owner, canManageOrgMembers: false })).toEqual(['dashboard', 'brands', 'people'])
  })

  it('hides the dashboard from billing, who sees no brands', () => {
    expect(ids({ ...owner, canViewProjects: false, canManageOrgMembers: false })).toEqual([
      'brands',
      'people',
    ])
  })

  it('hides the team from someone with access to one brand only', () => {
    expect(
      ids({ slug: 'acme', isMember: false, canViewProjects: false, canManageOrgMembers: false }),
    ).toEqual(['brands'])
  })

  it('has no team links for a person with no team', () => {
    expect(
      ids({ slug: null, isMember: false, canViewProjects: false, canManageOrgMembers: false }),
    ).toEqual([])
  })
})

describe('isCurrentNavItem', () => {
  const current = (path: string) =>
    mainNav(owner)
      .filter((i) => isCurrentNavItem(i, path))
      .map((i) => i.id)

  it.each([
    ['/orgs/acme', 'brands'],
    ['/orgs/acme/', 'brands'],
    ['/orgs/acme/projects/shop/versions', 'brands'],
    ['/orgs/acme/new-brand', 'brands'],
    ['/orgs/acme/dashboard', 'dashboard'],
    ['/orgs/acme/members', 'people'],
    ['/orgs/acme/members/m1', 'people'],
    ['/orgs/acme/audit', 'activity'],
    ['/orgs/acme/settings', 'settings'],
  ])('%s marks only %s', (path, id) => {
    expect(current(path)).toEqual([id])
  })

  it.each(['/dashboard', '/account', '/orgs/acme-two', '/orgs/acme/billing'])(
    '%s marks nothing',
    (path) => {
      expect(current(path)).toEqual([])
    },
  )
})

it('knows the parts of a brand, and nothing else', () => {
  expect(
    ['theme', 'versions', 'posts', 'keys', 'people', 'try', 'publish'].every(isBrandPart),
  ).toBe(true)
  expect(isBrandPart('delete')).toBe(false)
  expect(isBrandPart(undefined)).toBe(false)
})
