<script setup lang="ts">
  import type { Invite } from '~~/components/InviteMemberModal.vue'
  import type { PendingInvitation } from '~~/components/PendingInvitations.vue'
  import { organization, useSession } from '~~/lib/auth-client'
  import { orgWrites, orThrow } from '~~/lib/org-writes'
  import { serverErrorText } from '~~/lib/server-errors'
  import type { BrandsPayload } from '~~/server/lib/brands'
  import type { PeoplePage } from '~~/server/lib/people'
  import { dayOnly } from '~~/utils/relative-time'
  import { teamRoleFrom } from '~~/utils/roles'

  definePageMeta({ layout: 'app' })

  const { t, locale } = useI18n()
  const route = useRoute()
  const router = useRouter()
  const slug = computed(() => route.params.slug as string)
  const { activeOrg, canManageOrgMembers } = useOrgContext()

  type People = PeoplePage & {
    invitations: PendingInvitation[] | null
    rolesRenamed: boolean
    canGiveReach: boolean
  }

  // In the address, so that going back from a person keeps the search.
  const search = computed(() => (route.query.q as string) ?? '')
  const page = computed(() => Number(route.query.page) || 1)
  const show = (query: { q?: string; page?: number }) =>
    router.replace({ query: { q: query.q || undefined, page: query.page } })

  // No default: a list that never came must not look like an empty team.
  const { data, error, refresh } = await useAsyncData<People | null>(
    () => `people-${slug.value}`,
    async () => {
      const id = activeOrg.value?.id
      if (!id) return null
      const people = await ($fetch as (url: string, o: object) => Promise<People>)(
        `/api/orgs/${encodeURIComponent(id)}/people`,
        { query: { q: search.value || undefined, page: page.value } },
      )
      // The separate sign-in service keeps its own invitations.
      if (people.invitations === null && canManageOrgMembers.value) {
        const res = await organization.listInvitations({ query: { organizationId: id } })
        if (res.error) throw createError({ statusCode: res.error.status ?? 502 })
        people.invitations = (res.data ?? [])
          .filter((i) => i.status === 'pending')
          .map((i) => ({
            id: i.id,
            email: i.email,
            role: teamRoleFrom(i.role) ?? 'viewer',
            createdAt: new Date(i.createdAt).toISOString(),
            expiresAt: new Date(i.expiresAt).toISOString(),
          }))
      }
      return people
    },
    { default: () => null, watch: [() => activeOrg.value?.id, canManageOrgMembers, search, page] },
  )

  const rows = computed(() =>
    (data.value?.people ?? []).map((p) => ({
      id: p.userId,
      name: p.name || p.email || t('projectMembers.unknown'),
      email: p.email ?? '–',
      role: p.role ? t(`members.roles.${p.role}`) : '–',
      disabled: p.disabled,
      reach: p.role
        ? t('members.wholeTeam')
        : [...p.clients, ...p.brands].map((r) => r.name).join(', '),
      added: p.joinedAt ? dayOnly(new Date(p.joinedAt), locale.value) : '–',
    })),
  )
  // Everyone may open their own page; an owner all of them.
  const session = useSession()
  const mayOpen = (id: unknown) => canManageOrgMembers.value || id === session.value.data?.user?.id

  const inviteToast = useInviteToast()
  const showInvite = ref(false)
  const inviting = ref(false)
  const inviteError = ref<string | null>(null)
  const choices = ref<Pick<BrandsPayload, 'clients' | 'brands'>>({ clients: [], brands: [] })

  async function openInvite() {
    inviteError.value = null
    if (data.value?.canGiveReach) {
      // Without them the whole team can still be given.
      choices.value = await $fetch<BrandsPayload>('/api/brands', {
        query: { organizationSlug: slug.value },
      }).catch(() => ({ clients: [], brands: [] }))
    }
    showInvite.value = true
  }

  async function sendInvite(invite: Invite) {
    if (!activeOrg.value?.id) return
    inviting.value = true
    inviteError.value = null
    const res = await orgWrites.inviteMember(activeOrg.value.id, invite)
    inviting.value = false
    if (res.error) {
      inviteError.value = serverErrorText(t, res.error, 'members.inviteError')
      return
    }
    showInvite.value = false
    inviteToast(res.data, 'inviteSent')
    await refresh()
  }

  const resend = ({ email, role, clientIds, projectIds }: PendingInvitation) =>
    orThrow(
      orgWrites.inviteMember(activeOrg.value!.id, {
        email,
        role,
        resend: true,
        ...(clientIds && { clientIds }),
        ...(projectIds && { projectIds }),
      }),
    )
  const cancel = ({ id }: PendingInvitation) =>
    orThrow(organization.cancelInvitation({ invitationId: id }))
</script>

<template>
  <section class="p-6 flex flex-col gap-8">
    <GTPageHeader :title="t('members.title')" :description="t('members.intro')">
      <GTButton v-if="canManageOrgMembers" @click="openInvite">{{ t('members.invite') }}</GTButton>
    </GTPageHeader>

    <GTAlert v-if="error?.statusCode === 403" variant="info" :heading="t('members.onlyTeam')" />
    <GTAlert v-else-if="error" variant="error" :heading="t('members.loadFailed')">
      <GTButton size="sm" variant="secondary" @click="refresh()">{{ t('brands.retry') }}</GTButton>
    </GTAlert>
    <p v-else-if="!data" class="m-0" role="status">{{ t('memberDetail.loading') }}</p>

    <template v-else>
      <GTAlert v-if="data.rolesRenamed" variant="info" :heading="t('members.threeRoles.title')">
        <p class="m-0">{{ t('members.threeRoles.body') }}</p>
      </GTAlert>

      <div class="flex flex-col gap-4">
        <div v-if="search || data.total > 10" class="people-search">
          <GTSearchField
            :model-value="search"
            :label="t('members.search')"
            :placeholder="t('members.search')"
            :button-label="t('members.searchButton')"
            :debounce="300"
            @update:model-value="show({ q: $event })"
          />
        </div>
        <p v-if="!rows.length" class="m-0" role="status">{{ t('members.noneFound') }}</p>
        <GTTable
          v-else
          :caption="t('members.active')"
          :columns="[
            { key: 'name', label: t('members.colMember') },
            { key: 'email', label: t('members.colEmail') },
            { key: 'role', label: t('members.colRole') },
            { key: 'reach', label: t('members.colReach') },
            { key: 'added', label: t('members.colAdded') },
            { key: 'actions', label: t('members.colActions'), labelHidden: true },
          ]"
          :rows="rows"
          responsive
          stack-below="lg"
        >
          <template #cell-name="{ row }">
            <span class="person">
              <GTAvatar :name="String(row.name)" size="sm" decorative />
              <span class="person__text">{{ row.name }}</span>
              <GTBadge v-if="row.disabled">{{ t('members.disabled') }}</GTBadge>
            </span>
          </template>
          <template #cell-email="{ value }"
            ><span class="person__text">{{ value }}</span></template
          >
          <template #cell-reach="{ value }"
            ><span class="person__text">{{ value }}</span></template
          >
          <template #cell-actions="{ row }">
            <NuxtLink v-if="mayOpen(row.id)" :to="`/orgs/${slug}/members/${row.id}`">
              {{ t(canManageOrgMembers ? 'members.manage' : 'members.own')
              }}<span class="visually-hidden">, {{ row.name }}</span>
            </NuxtLink>
          </template>
        </GTTable>
        <GTPagination
          v-if="data.total > data.pageSize"
          :page="data.page"
          :page-size="data.pageSize"
          :total="data.total"
          :aria-label="t('members.pages')"
          :of-label="t('members.of')"
          :previous-label="t('members.previous')"
          :next-label="t('members.next')"
          @update:page="show({ q: search, page: $event })"
        />
      </div>

      <PendingInvitations
        v-if="data.invitations?.length"
        :invitations="data.invitations"
        show-reach
        :resend="resend"
        :cancel="cancel"
        :refresh="refresh"
      />
    </template>

    <InviteMemberModal
      v-model:open="showInvite"
      :title="t('members.invite')"
      descriptions="members.roleDescriptions"
      :clients="choices.clients"
      :brands="choices.brands"
      :loading="inviting"
      :error="inviteError"
      @submit="sendInvite"
    />
  </section>
</template>

<style scoped>
  /* A search field as wide as the page looks like a page-wide task; no utility sets max-width. */
  .people-search {
    max-width: 24rem;
  }
</style>
