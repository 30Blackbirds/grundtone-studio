import { describe, expect, it, vi } from 'vitest'

// The question is about settings only, and is asked where there is no database.
vi.mock('~~/server/db', () => ({ db: {} }))

const { canGiveReach } = await import('./reach')

describe('canGiveReach', () => {
  it.each([
    ['local', 'local', true],
    ['oidc', 'local', true],
    ['better-auth', 'local', false],
    ['local', 'pdp', false],
  ])('sign-in %s with permissions %s: %s', (AUTH_MODE, AUTHORIZER, expected) => {
    expect(canGiveReach({ AUTH_MODE, AUTHORIZER })).toBe(expected)
  })
})
