import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3, PROJECT } from '~~/tests/helpers/endpoint-fixtures'

const headers = new Map<string, string>()
vi.mock('h3', () => ({
  ...mockH3(),
  setHeader: (_e: unknown, name: string, value: string) => headers.set(name, value),
}))
vi.stubGlobal('defineRouteMeta', () => {})

const objects = new Map<string, Buffer>()
const read: string[] = []
vi.mock('~~/server/lib/storage', () => ({
  paths: () => ({
    draftAsset: (n: string) => `draft/${n}`,
    currentAsset: (n: string) => `current/${n}`,
  }),
  getObjectAsBuffer: (key: string) => {
    read.push(key)
    return Promise.resolve(objects.get(key) ?? null)
  },
}))
const requireProjectAccess = vi.fn()
vi.mock('~~/server/lib/project-access', () => ({
  requireProjectAccess: (...args: unknown[]) => requireProjectAccess(...args),
}))

const handler = (await import('./[...file].get')).default as unknown as (
  e: unknown,
) => Promise<Buffer>
const get = (file: string) => handler(fakeEvent({ params: { projectId: PROJECT.id, file } }))

beforeEach(() => {
  objects.clear()
  headers.clear()
  read.length = 0
  requireProjectAccess.mockReset().mockResolvedValue({})
})

describe('GET /api/projects/:id/assets/:file', () => {
  it('answers with the draft before the published file', async () => {
    objects.set('current/logo.svg', Buffer.from('old'))
    expect((await get('logo.svg')).toString()).toBe('old')
    objects.set('draft/logo.svg', Buffer.from('new'))
    expect((await get('logo.svg')).toString()).toBe('new')
  })

  it('needs viewer, checked before anything is read', async () => {
    requireProjectAccess.mockRejectedValue(Object.assign(new Error(), { statusCode: 403 }))
    await expect(get('logo.svg')).rejects.toMatchObject({ statusCode: 403 })
    expect(requireProjectAccess.mock.calls[0]!.slice(1)).toEqual([PROJECT.id, 'viewer'])
    expect(read).toEqual([])
  })

  it.each([
    '../v1/tokens.json',
    'tokens.json',
    'fonts/../logo.svg',
    'fonts/a.ttf',
    'logo.html',
    'constructor',
  ])('reads nothing for %s', async (file) => {
    await expect(get(file)).rejects.toMatchObject({ statusCode: 404 })
    expect(read).toEqual([])
  })

  it('answers 404 when neither has the file', async () => {
    await expect(get('fonts/heading-x-400.woff2')).rejects.toMatchObject({ statusCode: 404 })
  })

  it('is not cached and cannot run as a page', async () => {
    objects.set('draft/logo.svg', Buffer.from('<svg/>'))
    await get('logo.svg')
    expect(Object.fromEntries(headers)).toMatchObject({
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "sandbox; default-src 'none'",
    })
  })
})
