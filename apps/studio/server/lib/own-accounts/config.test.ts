import { describe, expect, it } from 'vitest'
import { authMode, ownsIdentity } from '../oidc/config'
import { readSessionConfig } from '../session-config'
import { readOwnAccountsConfig } from './config'

const base = {
  AUTH_MODE: 'local',
  AUTHORIZER: 'local',
  AUTH_SECRET: 'x'.repeat(32),
  NUXT_PUBLIC_APP_URL: 'https://studio.example.com',
}

describe('readOwnAccountsConfig', () => {
  it('needs nothing from another service', () => {
    expect(readOwnAccountsConfig(base)).toEqual({
      appUrl: 'https://studio.example.com',
      secret: base.AUTH_SECRET,
      signUp: 'invite',
    })
  })
  it.each([
    ['AUTHORIZER', 'pdp'],
    ['AUTH_SECRET', undefined],
    ['AUTH_SECRET', 'too-short'],
    ['NUXT_PUBLIC_APP_URL', undefined],
    ['NUXT_PUBLIC_APP_URL', 'http://studio.example.com'],
  ])('refuses %s=%s, names it, and prints no value', (name, value) => {
    const read = () => readOwnAccountsConfig({ ...base, [name]: value })
    expect(read).toThrow(name)
    if (name === 'AUTH_SECRET' && value) expect(read).not.toThrow(value)
  })
})

describe('signUpPolicy', () => {
  it('only invited people, unless the operator opens it; a typing error stops the start', () => {
    expect(readOwnAccountsConfig(base).signUp).toBe('invite')
    expect(readOwnAccountsConfig({ ...base, SIGN_UP: ' ' }).signUp).toBe('invite')
    expect(readOwnAccountsConfig({ ...base, SIGN_UP: 'open' }).signUp).toBe('open')
    expect(() => readOwnAccountsConfig({ ...base, SIGN_UP: 'Open' })).toThrow('SIGN_UP')
  })
})

describe('readSessionConfig', () => {
  it('own accounts: a confirmed address is always required, and https gives a __Host- cookie', () => {
    expect(readSessionConfig(base)).toMatchObject({
      requireEmailVerified: true,
      companyIssuer: null,
      cookie: { name: '__Host-studio_account_session', secure: true },
    })
    expect(
      readSessionConfig({ ...base, NUXT_PUBLIC_APP_URL: 'http://localhost:3000' }).cookie,
    ).toEqual({ name: 'studio_account_session', secure: false })
  })
  it('oidc: reads the OIDC settings, as before', () => {
    const cfg = readSessionConfig({
      ...base,
      AUTH_MODE: 'oidc',
      OIDC_ISSUER: 'https://idp.example.com',
      OIDC_CLIENT_ID: 'studio',
      OIDC_REQUIRE_EMAIL_VERIFIED: 'false',
      OIDC_SESSION_IDLE_HOURS: '1',
    })
    expect(cfg).toMatchObject({ requireEmailVerified: false, sessionIdleMs: 3_600_000 })
  })
})

describe('modes', () => {
  it('Studio owns people and teams in local and oidc mode only', () => {
    expect(authMode({ AUTH_MODE: 'local' })).toBe('local')
    expect(ownsIdentity({ AUTH_MODE: 'local' })).toBe(true)
    expect(ownsIdentity({ AUTH_MODE: 'oidc' })).toBe(true)
    expect(ownsIdentity({})).toBe(true)
    expect(ownsIdentity({ AUTH_ISSUER: 'https://auth.example.com' })).toBe(false)
  })
})
