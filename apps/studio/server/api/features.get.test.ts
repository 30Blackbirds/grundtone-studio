import { afterEach, describe, expect, it, vi } from 'vitest'

vi.stubGlobal('defineRouteMeta', () => {})
vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
const features = (await import('./features.get')).default as unknown as () => { signUp: string }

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
