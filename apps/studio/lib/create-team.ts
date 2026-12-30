import { organization } from '~~/lib/auth-client'
import { orgWrites, type OrgWriteResult } from '~~/lib/org-writes'
import { SLUG_MAX, slugify } from '~~/utils/slug'

// Studio's own accounts answer with the first, the separate sign-in service with
// one of the others.
const TAKEN = [
  'slug_taken',
  'ORGANIZATION_ALREADY_EXISTS',
  'ORGANIZATION_SLUG_ALREADY_TAKEN',
] as const

/**
 * Makes a team from its name alone, and its address from the name. Other people's
 * teams cannot be listed, so a taken address is only known from the refusal: then
 * a short random ending is added, once.
 */
export async function createTeam(name: string): Promise<OrgWriteResult<{ slug: string }>> {
  const wanted = slugify(name) || 'team'
  let slug = wanted
  let res = await orgWrites.create({ name, slug })
  if (TAKEN.some((code) => code === res.error?.code)) {
    const ending = `-${crypto.randomUUID().slice(0, 6)}`
    slug = `${wanted.slice(0, SLUG_MAX - ending.length)}${ending}`
    res = await orgWrites.create({ name, slug })
  }
  if (res.error) return { data: null, error: res.error }
  if (res.data?.id) await organization.setActive({ organizationId: res.data.id })
  return { data: { slug }, error: null }
}
