import { computed, ref } from 'vue'
import { afterAll, expect, it, vi } from 'vitest'

const session = vi.hoisted(() => ({ value: { data: null as unknown } }))
vi.mock('~~/lib/auth-client', () => ({ useSession: () => session }))
const mode = ref('local')
vi.stubGlobal('computed', computed)
vi.stubGlobal('useAuthMode', () => mode)
const { useManagedByIdp } = await import('./useManagedByIdp')
afterAll(() => vi.unstubAllGlobals())

it.each([
  ['oidc', null, true],
  ['better-auth', { companyAccount: true }, false],
  ['local', null, undefined],
  ['local', { companyAccount: true }, true],
  ['local', { companyAccount: false }, false],
])('%s mode, person %j: %s', (now, user, answer) => {
  mode.value = now
  session.value = { data: user && { user } }
  expect(useManagedByIdp().value).toBe(answer)
})
