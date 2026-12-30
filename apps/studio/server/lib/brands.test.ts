import { describe, expect, it } from 'vitest'
import { assembleBrands } from './brands'

type Input = Parameters<typeof assembleBrands>[0]
const colors = (primary: string) => ({ colors: { primary } })
const live = (tokensJson: Record<string, unknown>) => ({
  projectId: 'p1',
  version: 3,
  publishedAt: new Date('2026-07-01T10:00:00Z'),
  tokensJson,
})
const assemble = (over: Partial<Input> = {}) =>
  assembleBrands({
    canCreate: false,
    canRenameClients: false,
    canDeleteClients: false,
    clients: [],
    projects: [{ id: 'p1', slug: 'shop', name: 'Sort Sol Shop', clientId: null }],
    live: [],
    drafts: [],
    editable: new Set(),
    activity: [],
    ...over,
  })
const brand = (over: Partial<Input>) => assemble(over).brands[0]!

describe('the state of a brand', () => {
  it('is empty when nothing was ever saved', () => {
    expect(brand({})).toMatchObject({ color: null, live: null, hasDraft: false, warnings: 0 })
  })

  it('shows the colour of the draft before the first publish', () => {
    expect(brand({ drafts: [{ projectId: 'p1', tokensJson: colors('#b3261e') }] })).toMatchObject({
      color: '#b3261e',
      live: null,
      hasDraft: true,
    })
  })

  it('says both live and draft, and keeps the live colour', () => {
    const b = brand({
      live: [live(colors('#0059b3'))],
      drafts: [{ projectId: 'p1', tokensJson: colors('#b3261e') }],
    })
    expect(b).toMatchObject({
      color: '#0059b3',
      live: { version: 3, publishedAt: '2026-07-01T10:00:00.000Z' },
      hasDraft: true,
    })
  })

  it('counts the warnings of the draft, the one that can still be changed', () => {
    const hard = { colors: { primary: '#ffffff', onPrimary: '#ffffff' } }
    const without = brand({ live: [live(colors('#0059b3'))] }).warnings
    const withDraft = brand({
      live: [live(colors('#0059b3'))],
      drafts: [{ projectId: 'p1', tokensJson: hard }],
    }).warnings
    expect(withDraft).toBeGreaterThan(without)
  })

  it('has no colour when the theme sets none', () => {
    expect(brand({ live: [live({ radius: { md: '4px' } })] }).color).toBeNull()
  })

  it('says who may edit, brand by brand', () => {
    expect(brand({ editable: new Set(['p1']) }).canEdit).toBe(true)
    expect(brand({ editable: new Set(['p2']) }).canEdit).toBe(false)
  })
})

it('sorts brands and clients by name', () => {
  const projects = ['Tv-2', 'Ærø', 'Gasolin', 'Ally'].map((name) => ({
    id: name,
    slug: name,
    name,
    clientId: null,
  }))
  expect(assemble({ projects, clients: projects }).clients.map((c) => c.name)).toEqual([
    'Ally',
    'Gasolin',
    'Tv-2',
    'Ærø',
  ])
  expect(assemble({ projects }).brands.map((b) => b.name)).toEqual([
    'Ally',
    'Gasolin',
    'Tv-2',
    'Ærø',
  ])
})

it('links a change to its brand only while the brand is there', () => {
  const row = {
    action: 'config.published',
    actorEmail: 'a@example.com',
    targetLabel: 'Shop',
    createdAt: '2026-07-01T10:00:00.000Z',
  }
  const { activity } = assemble({
    activity: [
      { ...row, id: '1', targetType: 'project', targetId: 'p1' },
      { ...row, id: '2', targetType: 'project', targetId: 'deleted' },
      { ...row, id: '3', targetType: 'member', targetId: 'p1' },
    ],
  })
  expect(activity.map((a) => a.brandSlug)).toEqual(['shop', null, null])
})
