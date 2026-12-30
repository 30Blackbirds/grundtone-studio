import { describe, expect, it } from 'vitest'
import { invitationErrorKey, thrownInvitationErrorKey } from './invitation-errors'

describe('the text for an invitation that could not be answered', () => {
  it.each([403, 404, 409, 410])('%i: one text, whatever is wrong with it', (status) => {
    expect(invitationErrorKey({ status })).toBe('invitation.errors.invalid')
  })

  it('says it when only the confirmation is missing', () => {
    expect(invitationErrorKey({ status: 403, code: 'email_unverified' })).toBe(
      'invitation.errors.unverified',
    )
  })

  it('a server that does not answer is not a bad invitation', () => {
    expect(invitationErrorKey({ status: 500 })).toBe('invitation.acceptError')
    expect(invitationErrorKey({})).toBe('invitation.acceptError')
    expect(thrownInvitationErrorKey(null)).toBe('invitation.acceptError')
  })

  it('reads the code out of a thrown answer', () => {
    const err = { statusCode: 403, data: { data: { code: 'email_unverified' } } }
    expect(thrownInvitationErrorKey(err)).toBe('invitation.errors.unverified')
  })
})
