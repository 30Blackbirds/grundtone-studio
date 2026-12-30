import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeEvent, mockH3, ORG, PROJECT, SESSION } from '~~/tests/helpers/endpoint-fixtures'

// The real check of the picture; storage, access and the log are stand-ins.
vi.mock('h3', () => mockH3())
const stored: string[] = []
vi.mock('~~/server/lib/storage', () => ({
  paths: () => ({ draftAsset: (name: string) => `draft/${name}` }),
  putObject: async (key: string) => void stored.push(key),
}))
const requireProjectAccess = vi.fn()
vi.mock('~~/server/lib/project-access', () => ({
  requireProjectAccess: (...args: unknown[]) => requireProjectAccess(...args),
}))
const audited: unknown[] = []
vi.mock('~~/server/lib/audit', () => ({
  recordAuditEvent: async (_event: unknown, entry: unknown) => void audited.push(entry),
}))

type Handler = (event: unknown) => Promise<{ file: string; type: string }>
const icon = (await import('./icon.post')).default as unknown as Handler
const logo = (await import('./logo.post')).default as unknown as Handler

const svg = (size: string) => Buffer.from(`<svg viewBox="0 0 ${size}"><rect/></svg>`)
const call = (handler: Handler, body: Buffer, query: Record<string, string> = {}) =>
  handler(fakeEvent({ params: { projectId: PROJECT.id }, body, query }))

beforeEach(() => {
  stored.length = audited.length = 0
  requireProjectAccess.mockReset().mockResolvedValue({
    userId: SESSION.user.id,
    project: PROJECT,
    organization: ORG,
    role: 'editor',
  })
})

describe('POST assets/icon', () => {
  it.each([
    ['favicon', /^favicon-[0-9a-f]{16}\.svg$/],
    ['appIcon', /^app-icon-[0-9a-f]{16}\.svg$/],
  ])('stores a %s under its own name and writes it in the log', async (kind, name) => {
    const res = await call(icon, svg('24 24'), { kind })
    expect(res).toEqual({ file: expect.stringMatching(name), type: 'svg' })
    expect(stored).toEqual([`draft/${res.file}`])
    expect(audited).toEqual([
      expect.objectContaining({
        action: 'asset.icon_uploaded',
        targetId: PROJECT.id,
        after: { kind, file: res.file, type: 'svg' },
      }),
    ])
    expect(requireProjectAccess).toHaveBeenCalledWith(expect.anything(), PROJECT.id, 'editor')
  })

  it('refuses a picture that is not square with its size, and stores nothing', async () => {
    await expect(call(icon, svg('90 60'), { kind: 'favicon' })).rejects.toMatchObject({
      statusCode: 400,
      data: { code: 'not_square', width: 90, height: 60 },
    })
    expect([stored, audited]).toEqual([[], []])
  })

  it('refuses another kind, no kind and no file', async () => {
    for (const query of [{}, { kind: 'logo' }]) {
      await expect(call(icon, svg('24 24'), query as never)).rejects.toMatchObject({
        statusCode: 400,
      })
    }
    await expect(call(icon, Buffer.alloc(0), { kind: 'favicon' })).rejects.toMatchObject({
      statusCode: 400,
    })
    expect(stored).toEqual([])
  })

  it('stores nothing for a person who may only look', async () => {
    requireProjectAccess.mockRejectedValue(Object.assign(new Error('no'), { statusCode: 403 }))
    await expect(call(icon, svg('24 24'), { kind: 'favicon' })).rejects.toMatchObject({
      statusCode: 403,
    })
    expect([stored, audited]).toEqual([[], []])
  })
})

describe('POST assets/logo with a kind', () => {
  it('stores the logo for dark pages beside the first, whatever its shape', async () => {
    const res = await call(logo, svg('90 60'), { kind: 'logoDark' })
    expect(res.file).toMatch(/^logo-dark-[0-9a-f]{16}\.svg$/)
    expect(audited).toEqual([
      expect.objectContaining({
        action: 'asset.logo_uploaded',
        after: expect.objectContaining({ kind: 'logoDark' }),
      }),
    ])
    await expect(call(logo, svg('90 60'), { kind: 'favicon' })).rejects.toMatchObject({
      statusCode: 400,
    })
  })
})
