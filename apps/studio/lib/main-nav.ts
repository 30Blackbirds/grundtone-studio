// The menu of the signed-in shell: a row of words on a computer, a bar at the
// bottom on a phone.

export interface MainNavItem {
  id: 'dashboard' | 'brands' | 'people' | 'activity' | 'settings'
  to: string
  icon: string
  labelKey: string
}

export interface MainNavContext {
  /** The team the menu is for; null for a person with no team. */
  slug: string | null
  /** False for someone invited to a single brand: they do not see the team. */
  isMember: boolean
  /** Everyone in the team but billing. */
  canViewProjects: boolean
  canManageOrgMembers: boolean
}

export function mainNav({
  slug,
  isMember,
  canViewProjects,
  canManageOrgMembers,
}: MainNavContext): MainNavItem[] {
  const org = `/orgs/${slug}`
  const items: (MainNavItem | false)[] = [
    slug !== null &&
      canViewProjects && {
        id: 'dashboard',
        to: `${org}/dashboard`,
        icon: 'layout-grid',
        labelKey: 'nav.dashboard',
      },
    slug !== null && { id: 'brands', to: org, icon: 'layers', labelKey: 'nav.brands' },
    slug !== null &&
      isMember && { id: 'people', to: `${org}/members`, icon: 'users', labelKey: 'nav.people' },
    slug !== null &&
      canManageOrgMembers && {
        id: 'activity',
        to: `${org}/audit`,
        icon: 'activity',
        labelKey: 'nav.activity',
      },
    slug !== null &&
      canManageOrgMembers && {
        id: 'settings',
        to: `${org}/settings`,
        icon: 'settings',
        labelKey: 'nav.settings',
      },
  ]
  return items.filter((item) => item !== false)
}

export function isCurrentNavItem(item: MainNavItem, path: string): boolean {
  const at = path.replace(/\/$/, '')
  if (item.id === 'brands') {
    return at === item.to || at === `${item.to}/new-brand` || at.startsWith(`${item.to}/projects/`)
  }
  return at === item.to || at.startsWith(`${item.to}/`)
}

/** The parts of a brand in its menu, in order. */
export const BRAND_MENU = ['theme', 'versions', 'posts', 'keys', 'people'] as const
/** Each is an address under the brand. The last two are steps on the way, not places in the menu. */
export const BRAND_PARTS = [...BRAND_MENU, 'try', 'publish'] as const
export type BrandPart = (typeof BRAND_PARTS)[number]

export function isBrandPart(value: unknown): value is BrandPart {
  return BRAND_PARTS.includes(value as BrandPart)
}
