import { describe, expect, it } from 'vitest'
import en from '../i18n/locales/en.json'
import da from '../i18n/locales/da.json'
import { serverErrorText } from './server-errors'

const text = (error: unknown) => serverErrorText((k) => k, error, 'fallback')

describe('the text for a failed call', () => {
  it('knows the code of a thrown error and of an answer', () => {
    expect(text({ statusCode: 409, data: { data: { code: 'slug_taken' } } })).toBe(
      'errors.slug_taken',
    )
    expect(text({ status: 409, code: 'last_owner' })).toBe('errors.last_owner')
  })

  it.each([
    new Error('[POST] "/api/projects": 500 Server Error'),
    { message: 'English from the server', code: 'something_else' },
    null,
  ])('never shows what the server wrote: %j', (error) => {
    expect(text(error)).toBe('fallback')
  })

  it('has the same texts in both languages', () => {
    expect(Object.keys(en.errors)).toEqual(Object.keys(da.errors))
    expect(Object.keys(en.errors)).toContain('slug_taken')
  })
})
