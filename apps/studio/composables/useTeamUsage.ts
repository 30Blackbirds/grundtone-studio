import type { BrandsPayload } from '~~/server/lib/brands'
import type { CountingSource } from '~~/server/lib/cdn-counts'
import type { TeamUse } from '~~/server/lib/team-use'
import type { Usage } from '~~/server/lib/usage'

export type TeamUsage = Usage & {
  counting: CountingSource
  team: TeamUse | null
  cdnClearedAt: string | null
}

export const PERIODS = ['7', '30', '90']
export const ALL = 'all'

/** The numbers of the team in the address, for the period, client and brand that are chosen there. */
export function useTeamUsage(slug: Ref<string>) {
  const { activeOrg, refreshOrgs } = useOrgContext()
  const route = useRoute()
  const router = useRouter()

  // In the address, so a view can be shared and survives a reload.
  const days = computed(() =>
    PERIODS.includes(route.query.days as string) ? (route.query.days as string) : '30',
  )
  const client = computed(() => (route.query.client as string) || ALL)
  const brand = computed(() => (route.query.brand as string) || ALL)
  const choose = (change: Record<string, string>) =>
    router.replace({
      query: Object.fromEntries(
        Object.entries({ ...route.query, ...change }).filter(([, value]) => value !== ALL),
      ),
    })

  const { data, error, status, refresh } = useAsyncData(
    () => `usage-${slug.value}`,
    async () => {
      // An empty list of teams can be one that is still on its way.
      if (!activeOrg.value) await refreshOrgs()
      const org = activeOrg.value
      if (!org) throw createError({ statusCode: 403, statusMessage: 'Not in the team' })
      // Kept with the answer: the address can be ahead of the numbers on the page.
      const of = { client: client.value, brand: brand.value }
      const [list, usage] = await Promise.all([
        $fetch<BrandsPayload>('/api/brands', { query: { organizationSlug: org.slug } }),
        $fetch<TeamUsage>(`/api/orgs/${org.id}/usage`, {
          query: {
            days: days.value,
            client: of.client === ALL ? undefined : of.client,
            brand: of.brand === ALL ? undefined : of.brand,
          },
        }),
      ])
      return { list, usage, of }
    },
    { default: () => null, watch: [() => activeOrg.value?.id, days, client, brand] },
  )
  const noAccess = computed(() => error.value?.statusCode === 403)

  return { days, client, brand, choose, data, error, status, refresh, noAccess }
}
