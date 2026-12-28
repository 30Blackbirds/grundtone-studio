import { createError, type H3Event } from 'h3'
import type { AuthActor } from '../middleware/auth'

/**
 * The signed-in person, or a refusal: 401 for nobody, 403 for an API key.
 *
 * For what belongs to people: organisations, their members and a person's own
 * account. A key edits the projects it was granted and holds no org role, so it
 * must not become an owner or read who else is there.
 */
export function requirePerson(event: H3Event): AuthActor {
  const actor = event.context.auth
  if (!actor) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  if (actor.sub.startsWith('machine:')) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Not available to API keys',
      data: { code: 'person_required' },
    })
  }
  return actor
}
