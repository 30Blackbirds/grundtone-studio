import { describe, expect, it } from 'vitest'
import { publishBody } from './publish.js'

describe('publishBody', () => {
  it('sends the note and the choice under the names the API takes', () => {
    expect(publishBody({ note: 'New colour for spring', acceptPoorContrast: true })).toEqual({
      note: 'New colour for spring',
      acceptPoorContrast: true,
    })
  })

  it('never accepts poor contrast by itself', () => {
    expect(publishBody({})).toEqual({})
  })
})
