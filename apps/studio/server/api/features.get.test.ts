import { afterEach, describe, expect, it, vi } from 'vitest'

// The endpoint reads no data, but a policy it asks lives next to code that does.
vi.mock('~~/server/db', () => ({ db: {} }))
vi.stubGlobal('defineRouteMeta', () => {})
vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
const features = (await import('./features.get')).default as unknown as () => {
  signUp: string
  companySignIn: boolean
  createOrganizations: boolean
}

afterEach(() => vi.unstubAllEnvs())

describe('GET /api/features — who can sign up', () => {
  it.each([
    ['better-auth', '', '', 'open'],
    ['oidc', 'mail.example.com', 'open', 'closed'],
    ['local', 'mail.example.com', '', 'invite'],
    ['local', 'mail.example.com', 'open', 'open'],
    ['local', '', 'open', 'closed'],
  ])('%s, mail server "%s", SIGN_UP "%s": %s', (mode, smtp, signUp, answer) => {
    vi.stubEnv('AUTH_MODE', mode)
    vi.stubEnv('SMTP_HOST', smtp)
    vi.stubEnv('SIGN_UP', signUp)
    expect(features().signUp).toBe(answer)
  })
})

it.each([
  ['better-auth', 'https://idp.example.com', false],
  ['oidc', 'https://idp.example.com', true],
  ['local', 'https://idp.example.com', true],
  ['local', '', false],
])('GET /api/features — %s with issuer "%s": company sign-in %s', (mode, issuer, answer) => {
  vi.stubEnv('AUTH_MODE', mode)
  vi.stubEnv('OIDC_ISSUER', issuer)
  vi.stubEnv('OIDC_CLIENT_ID', '')
  expect(features().companySignIn).toBe(answer)
})

it.each([
  ['better-auth', '', true],
  ['local', '', false],
  ['oidc', 'operator', false],
  ['local', 'users', true],
])('GET /api/features — %s with ORG_CREATION "%s": new organizations %s', (mode, who, answer) => {
  vi.stubEnv('AUTH_MODE', mode)
  vi.stubEnv('ORG_CREATION', who)
  expect(features().createOrganizations).toBe(answer)
})
