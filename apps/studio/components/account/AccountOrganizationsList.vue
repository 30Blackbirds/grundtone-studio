<script setup lang="ts">
  import { organization, useSession } from '~~/lib/auth-client'
  import { orgWrites } from '~~/lib/org-writes'
  import { serverErrorText } from '~~/lib/server-errors'
  import { teamRoleFrom } from '~~/utils/roles'

  const { t } = useI18n()
  const session = useSession()
  const userId = computed(() => session.value.data?.user?.id)

  const { data: orgs, refresh } = await useAsyncData('account-orgs', async () => {
    const res = await organization.list({
      fetchOptions: { headers: useRequestHeaders(['cookie']) as Record<string, string> },
    })
    return res.data ?? []
  })

  // With accounts in Studio the list has the roles. The separate sign-in service gives
  // them one team at a time.
  const { data: roleByOrg, refresh: refreshRoles } = await useAsyncData(
    'account-org-roles',
    async () =>
      Object.fromEntries(
        await Promise.all(
          (orgs.value ?? []).map(async (org) => {
            const { role } = org as { role?: string | null }
            if (role !== undefined) return [org.id, teamRoleFrom(role)] as const
            const full = await organization.getFullOrganization({
              query: { organizationId: org.id },
              fetchOptions: { headers: useRequestHeaders(['cookie']) as Record<string, string> },
            })
            const me = full.data?.members?.find((m) => m.userId === userId.value)
            return [org.id, teamRoleFrom(me?.role)] as const
          }),
        ),
      ),
    { watch: [orgs, userId] },
  )
  const roleText = (orgId: string) => {
    const role = roleByOrg.value?.[orgId]
    return role
      ? t('account.organizations.role', { role: t(`members.roles.${role}`) })
      : t('memberDetail.onlySome')
  }

  const toast = useToast()
  const leaving = ref<string | null>(null)
  const error = ref<string | null>(null)
  const pendingLeave = ref<{ id: string; name: string } | null>(null)

  async function confirmLeaveOrg() {
    const org = pendingLeave.value
    if (!org) return
    leaving.value = org.id
    error.value = null
    const res = await orgWrites.leave(org.id)
    leaving.value = null
    if (res.error) {
      error.value = serverErrorText(t, res.error, 'account.organizations.leaveError')
      pendingLeave.value = null
      return
    }
    pendingLeave.value = null
    toast.success(t('toasts.leftOrg'))
    await refresh()
    await refreshRoles()
  }
</script>

<template>
  <div class="flex flex-col gap-4">
    <GTAlert v-if="error" variant="error" :heading="error" />
    <p v-if="!orgs?.length" class="m-0">{{ t('account.organizations.empty') }}</p>
    <ul v-else class="list-reset brand-lines">
      <li v-for="org in orgs" :key="org.id">
        <div>
          <strong>{{ org.name }}</strong>
          <p class="m-0 text-sm">
            {{ roleText(org.id) }}
          </p>
        </div>
        <div class="flex gap-2">
          <GTButton as="a" :href="`/orgs/${org.slug}`" variant="secondary" size="sm">
            {{ t('account.organizations.open') }}
            <span class="visually-hidden">{{ org.name }}</span>
          </GTButton>
          <GTButton
            variant="outlined"
            size="sm"
            :loading="leaving === org.id"
            @click="pendingLeave = { id: org.id, name: org.name }"
          >
            {{ t('account.organizations.leave') }}
            <span class="visually-hidden">{{ org.name }}</span>
          </GTButton>
        </div>
      </li>
    </ul>

    <GTConfirmDialog
      :open="pendingLeave !== null"
      :title="t('account.organizations.leaveAsk', { org: pendingLeave?.name ?? '' })"
      :message="t('account.organizations.leaveConfirm')"
      :confirm-label="t('account.organizations.leave')"
      :cancel-label="t('app.cancel')"
      :close-label="t('app.close')"
      destructive
      :loading="leaving !== null"
      @confirm="confirmLeaveOrg"
      @update:open="(v: boolean) => !v && (pendingLeave = null)"
    />
  </div>
</template>
