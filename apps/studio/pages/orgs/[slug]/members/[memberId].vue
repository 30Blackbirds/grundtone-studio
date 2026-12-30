<script setup lang="ts">
  import { serverErrorText } from '~~/lib/server-errors'
  import { ownsIdentity } from '~~/lib/account-identity'
  import { organization } from '~~/lib/auth-client'
  import { orgWrites } from '~~/lib/org-writes'
  import { dayOnly } from '~~/utils/relative-time'
  import {
    ASSIGNABLE_ORG_ROLES,
    canAssignRole,
    canManageMember,
    isOrgRole,
    type AssignableOrgRole,
    type OrgRole,
  } from '~~/composables/useOrgRoles'

  definePageMeta({ layout: 'app' })

  const { t, locale } = useI18n()
  const route = useRoute()
  const router = useRouter()
  const slug = computed(() => route.params.slug as string)
  const memberId = computed(() => route.params.memberId as string)

  const { activeOrg, role: actorRole, refreshActiveMember } = useOrgContext()
  const authMode = useAuthMode()
  // Not in better-auth mode: ownership lives in Studio, and an owner may hand it over.
  const canTransfer = computed(
    () =>
      ownsIdentity(authMode.value) &&
      actorRole.value === 'owner' &&
      !!currentRole.value &&
      currentRole.value !== 'owner',
  )

  const { data: members, refresh } = await useAsyncData(
    () => `member-detail-${memberId.value}`,
    async () => {
      if (!activeOrg.value?.id) return []
      const res = await organization.listMembers({
        query: { organizationId: activeOrg.value.id },
        fetchOptions: { headers: useRequestHeaders(['cookie']) as HeadersInit },
      })
      return res.data?.members ?? []
    },
    { default: () => [], watch: [activeOrg] },
  )

  const member = computed(() => members.value?.find((m) => m.id === memberId.value) ?? null)
  const currentRole = computed<OrgRole | null>(() =>
    isOrgRole(member.value?.role as string | undefined) ? (member.value?.role as OrgRole) : null,
  )

  interface ProjectRow {
    projectId: string
    projectName: string
    projectSlug: string
    role: string
  }

  const { data: projects } = await useAsyncData<ProjectRow[]>(
    () => `member-projects-${activeOrg.value?.id ?? 'none'}-${member.value?.userId ?? 'none'}`,
    async () => {
      if (!activeOrg.value?.id || !member.value?.userId) return []
      const fetcher = $fetch as (url: string, opts?: unknown) => Promise<ProjectRow[]>
      return await fetcher(
        `/api/orgs/${activeOrg.value.id}/members/${member.value.userId}/projects`,
        { headers: useRequestHeaders(['cookie']) },
      )
    },
    { default: () => [], watch: [member] },
  )

  // The picker only offers assignable roles (everything except owner). If the
  // member is already owner, we leave the selection empty so the dirty check
  // prevents a no-op save and the picker just acts as a read-only display.
  const selectedRole = ref<AssignableOrgRole | null>(null)
  watchEffect(() => {
    selectedRole.value =
      currentRole.value && currentRole.value !== 'owner' ? currentRole.value : null
  })

  const saving = ref(false)
  const saveError = ref<string | null>(null)
  const dirty = computed(
    () => selectedRole.value !== null && selectedRole.value !== currentRole.value,
  )

  const canManage = computed(() => {
    if (!actorRole.value || !currentRole.value) return false
    return canManageMember(actorRole.value, currentRole.value)
  })

  function roleAssignable(role: AssignableOrgRole): boolean {
    if (!actorRole.value) return false
    return canAssignRole(actorRole.value, role)
  }

  const roleOptions = computed(() =>
    ASSIGNABLE_ORG_ROLES.map((value) => ({
      value,
      label: t(`members.roles.${value}`),
      hint: t(`members.roleDescriptions.${value}`),
      disabled: value !== currentRole.value && !roleAssignable(value),
    })),
  )

  // What the role in the team gives on every brand.
  const inheritedProjectRole = computed<'admin' | 'viewer' | null>(() => {
    if (currentRole.value === 'owner' || currentRole.value === 'manager') return 'admin'
    if (currentRole.value === 'admin' || currentRole.value === 'member') return 'viewer'
    return null
  })

  async function save() {
    if (!activeOrg.value?.id || !selectedRole.value || !dirty.value) return
    saving.value = true
    saveError.value = null
    // Through studio's route, which records the role in studio as well; it
    // applies the same rank rules as this page and auth checks the role too.
    const res = await orgWrites.updateMemberRole(
      activeOrg.value.id,
      memberId.value,
      selectedRole.value,
    )
    saving.value = false
    if (res.error) {
      saveError.value = serverErrorText(t, res.error, 'memberDetail.saveError')
      return
    }
    await refresh()
    toast.success(t('toasts.roleChanged'))
  }

  const toast = useToast()
  const transferOpen = ref(false)
  const transferring = ref(false)
  const transferError = ref<string | null>(null)

  async function confirmTransfer() {
    if (!activeOrg.value?.id || !member.value?.userId) return
    transferring.value = true
    transferError.value = null
    try {
      const res = await orgWrites.transferOwnership(activeOrg.value.id, member.value.userId)
      if (res.error) {
        transferError.value = serverErrorText(t, res.error, 'memberDetail.transferError')
        return
      }
      transferOpen.value = false
      toast.success(t('toasts.ownershipTransferred'))
      await Promise.all([refresh(), refreshActiveMember()])
    } finally {
      transferring.value = false
    }
  }

  const removeOpen = ref(false)
  const removingMember = ref(false)
  const removeError = ref<string | null>(null)

  async function confirmRemove() {
    if (!activeOrg.value?.id) return
    removingMember.value = true
    removeError.value = null
    try {
      const res = await orgWrites.removeMember(activeOrg.value.id, memberId.value)
      if (res.error) {
        removeError.value = serverErrorText(t, res.error, 'memberDetail.removeError')
        return
      }
      removeOpen.value = false
      toast.success(t('toasts.memberRemoved'))
      await router.push(`/orgs/${slug.value}/members`)
    } finally {
      removingMember.value = false
    }
  }
</script>

<template>
  <section class="p-6 flex flex-col gap-8">
    <div>
      <PageBackLink :to="`/orgs/${slug}/members`" :label="t('nav.people')" />
      <GTPageHeader
        class="mt-4"
        :title="member?.user?.name || member?.user?.email || t('memberDetail.loading')"
      />
    </div>

    <template v-if="member">
      <GTSummaryList>
        <GTSummaryItem :label="t('members.colEmail')">
          <span class="person__text">{{ member.user?.email }}</span>
        </GTSummaryItem>
        <GTSummaryItem :label="t('memberDetail.currentRole')">
          {{ currentRole ? t(`members.roles.${currentRole}`) : '–' }}
        </GTSummaryItem>
        <GTSummaryItem :label="t('memberDetail.added')">
          {{
            member.createdAt
              ? dayOnly(new Date(member.createdAt as unknown as string), locale)
              : '–'
          }}
        </GTSummaryItem>
      </GTSummaryList>

      <section class="person-part">
        <h2 class="m-0">{{ t('memberDetail.organizationRole') }}</h2>
        <p v-if="!canManage" class="m-0">{{ t('memberDetail.cannotManageHierarchy') }}</p>
        <p v-else-if="currentRole === 'owner'" class="m-0">{{ t('memberDetail.ownerRole') }}</p>
        <form v-else class="flex flex-col gap-4" @submit.prevent="save">
          <GTRadioGroup
            :model-value="selectedRole ?? ''"
            :label="t('memberDetail.chooseRole')"
            :options="roleOptions"
            @update:model-value="selectedRole = $event as AssignableOrgRole"
          />
          <GTAlert v-if="saveError" variant="error" :heading="saveError" />
          <div>
            <GTButton type="submit" :disabled="!dirty" :loading="saving">
              {{ t('memberDetail.save') }}
            </GTButton>
          </div>
        </form>
      </section>

      <section class="person-part">
        <h2 class="m-0">{{ t('memberDetail.projectsHeading') }}</h2>
        <p class="m-0">
          {{
            inheritedProjectRole
              ? t('memberDetail.inheritedNotice', {
                  role: t(`members.roles.${currentRole}`),
                  projectRole: t(`projectMembers.roles.${inheritedProjectRole}`),
                })
              : t('memberDetail.noInherited')
          }}
        </p>
        <GTTable
          v-if="projects?.length"
          :caption="t('memberDetail.directCaption')"
          caption-visible
          :columns="[
            { key: 'projectName', label: t('memberDetail.brand') },
            { key: 'role', label: t('memberDetail.projectRole') },
          ]"
          :rows="projects as unknown as Record<string, unknown>[]"
        >
          <template #cell-projectName="{ row }">
            <NuxtLink :to="`/orgs/${slug}/projects/${row.projectSlug}/people`">
              {{ row.projectName }}
            </NuxtLink>
          </template>
          <template #cell-role="{ value }">{{ t(`projectMembers.roles.${value}`) }}</template>
        </GTTable>
        <p v-else class="m-0">{{ t('memberDetail.noProjects') }}</p>
      </section>

      <section v-if="canTransfer" class="person-part">
        <h2 class="m-0">{{ t('memberDetail.transferHeading') }}</h2>
        <p class="m-0">{{ t('memberDetail.confirmTransfer') }}</p>
        <div>
          <GTButton variant="secondary" @click="transferOpen = true">
            {{ t('memberDetail.transferAction') }}
          </GTButton>
        </div>
      </section>

      <section v-if="canManage && currentRole !== 'owner'" class="person-part">
        <h2 class="m-0">{{ t('memberDetail.removeHeading') }}</h2>
        <p class="m-0">{{ t('memberDetail.removeBody') }}</p>
        <div>
          <GTButton variant="negative" @click="removeOpen = true">
            {{ t('memberDetail.removeAction') }}
          </GTButton>
        </div>
      </section>

      <GTConfirmDialog
        v-model:open="transferOpen"
        :title="t('memberDetail.transferAction')"
        :confirm-label="t('memberDetail.transferAction')"
        :cancel-label="t('app.cancel')"
        :close-label="t('app.close')"
        :loading="transferring"
        @confirm="confirmTransfer"
      >
        <p class="m-0">{{ t('memberDetail.confirmTransfer') }}</p>
        <GTAlert v-if="transferError" variant="error" :heading="transferError" class="mt-3" />
      </GTConfirmDialog>

      <GTConfirmDialog
        v-model:open="removeOpen"
        :title="t('memberDetail.removeAction')"
        :confirm-label="t('memberDetail.removeAction')"
        :cancel-label="t('app.cancel')"
        :close-label="t('app.close')"
        destructive
        :loading="removingMember"
        @confirm="confirmRemove"
      >
        <p class="m-0">{{ t('memberDetail.confirmRemove') }}</p>
        <GTAlert v-if="removeError" variant="error" :heading="removeError" class="mt-3" />
      </GTConfirmDialog>
    </template>
  </section>
</template>

<style scoped>
  .person-part {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    max-width: 48rem;
  }
</style>
