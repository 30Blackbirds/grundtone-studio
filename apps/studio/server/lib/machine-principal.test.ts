import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { actAsMachine } from './machine-principal'

const fetchMock = vi.fn()
const event = () => ({ context: {} }) as unknown as Parameters<typeof actAsMachine>[0]
const KEY = { id: 'key-1', organizationId: 'org-1' }

beforeEach(() => {
  fetchMock.mockReset()
  fetchMock.mockResolvedValue({ token: 'jwt' })
  vi.stubGlobal('$fetch', fetchMock)
  // Configured in BOTH modes, so "no call" below is a decision and not a missing address.
  vi.stubEnv('AUTH_INTERNAL_URL', 'http://auth:3000')
  vi.stubEnv('MACHINE_TOKEN_SERVICE_SECRET', 'test-secret')
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('AUTHORIZER=local', () => {
  beforeEach(() => vi.stubEnv('AUTHORIZER', 'local'))

  it('names the key as the actor without calling any service', async () => {
    const e = event()
    await actAsMachine(e, KEY)
    expect(e.context.auth).toEqual({ sub: 'machine:key-1', tenant: 'org-1' })
    expect(e.context.authToken).toBeUndefined()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('AUTHORIZER=pdp', () => {
  beforeEach(() => vi.stubEnv('AUTHORIZER', 'pdp'))

  it('exchanges the key for the token the permissions service reads', async () => {
    const e = event()
    await actAsMachine(e, KEY)
    expect(fetchMock).toHaveBeenCalledWith(
      'http://auth:3000/api/auth/machine-token',
      expect.objectContaining({ method: 'POST', body: { keyId: 'key-1', org: 'org-1' } }),
    )
    expect(e.context.authToken).toBe('jwt')
    expect(e.context.auth).toEqual({ sub: 'machine:key-1', tenant: 'org-1' })
  })

  it('🔴 leaves the request unauthenticated when the exchange fails', async () => {
    fetchMock.mockRejectedValue(new Error('down'))
    const e = event()
    await actAsMachine(e, KEY)
    expect(e.context.auth).toBeUndefined()
  })

  it('🔴 leaves the request unauthenticated when the exchange is not configured', async () => {
    vi.stubEnv('MACHINE_TOKEN_SERVICE_SECRET', '')
    const e = event()
    await actAsMachine(e, KEY)
    expect(e.context.auth).toBeUndefined()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
