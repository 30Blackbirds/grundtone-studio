<script setup lang="ts">
  import type { Invite } from '~~/components/InviteMemberModal.vue'
  import type { PendingInvitation } from '~~/components/PendingInvitations.vue'
  import { orgWrites, orThrow } from '~~/lib/org-writes'
  import { serverErrorText } from '~~/lib/server-errors'
  import { ROLES, type Role } from '~~/utils/roles'

  const props = defineProps<{
    projectId: string
    clientName?: string | null
    canManage: boolean
  }>()
  const { t } = useI18n()
  const toast = useToast()

  interface OnBrand {
    userId: string
    name: string | null
    email: string | null
    disabled: boolean
    role: Role
    source: 'team' | 'client' | 'brand'
    /** The role given on this brand alone, if any. */
    own: Role | null
  }
  interface MembersResponse {
    people: OnBrand[]
    pending: PendingInvitation[]
  }

  // No default: a list that never came must not look like a brand nobody can open.
  const { data, error, refresh } = await useAsyncData<MembersResponse | null>(
    () => `project-members-${props.projectId}`,
    () =>
      ($fetch as (url: string, o: object) => Promise<MembersResponse>)(
        `/api/projects/${props.projectId}/members`,
        { headers: useRequestHeaders(['cookie']) },
      ),
    { default: () => null },
  )

  type Saved = { emailSent?: boolean }
  const inviteToast = useInviteToast()
  const showInvite = ref(false)
  const inviting = ref(false)
  const inviteError = ref<string | null>(null)

  const sendInvitation = ({ email, role }: Pick<Invite, 'email' | 'role'>) =>
    ($fetch as (url: string, o: object) => Promise<Saved>)(
      `/api/projects/${props.projectId}/members`,
      { method: 'POST', body: { email, role } },
    )

  async function invite(payload: Invite) {
    inviting.value = true
    inviteError.value = null
    try {
      const saved = await sendInvitation(payload)
      showInvite.value = false
      await refresh()
      inviteToast(saved, 'inviteSent')
    } catch (err) {
      inviteError.value = serverErrorText(t, err, 'members.inviteError')
    } finally {
      inviting.value = false
    }
  }

  const cancel = ({ id }: PendingInvitation) =>
    ($fetch as (url: string, o: object) => Promise<unknown>)(
      `/api/projects/${props.projectId}/invitations/${id}`,
      { method: 'DELETE' },
    )

  const saving = ref(false)
  const changeError = ref<string | null>(null)
  async function save(call: () => Promise<unknown>, done: string) {
    saving.value = true
    changeError.value = null
    try {
      await call()
      toast.success(t(done))
    } catch (err) {
      changeError.value = serverErrorText(t, err, 'memberDetail.accessError')
    }
    await refresh()
    saving.value = false
  }
  const changeRole = (userId: string, role: string) =>
    save(
      () => orThrow(orgWrites.setBrandRole(props.projectId, userId, role as Role)),
      'toasts.roleChanged',
    )

  const removing = ref<string | null>(null)
  async function confirmRemove() {
    const userId = removing.value
    if (!userId) return
    await save(
      () => orThrow(orgWrites.removeFromBrand(props.projectId, userId)),
      'toasts.memberRemoved',
    )
    removing.value = null
  }

  const VIA = {
    team: 'projectMembers.viaTeam',
    client: 'projectMembers.viaClient',
    brand: 'projectMembers.viaBrand',
  } as const
  const rows = computed(() =>
    (data.value?.people ?? []).map((m) => ({
      id: m.userId,
      name: m.name || m.email || t('projectMembers.unknown'),
      email: m.email ?? '–',
      disabled: m.disabled,
      role: t(`members.roles.${m.role}`),
      via: t(VIA[m.source], { client: props.clientName ?? '' }),
      own: m.own,
    })),
  )
  const roleOptions = computed(() =>
    ROLES.map((value) => ({ value, label: t(`members.roles.${value}`) })),
  )
</script>

<template>
  <div class="flex flex-col gap-8">
    <section class="flex flex-col gap-4">
      <header class="flex flex-wrap gap-3 justify-between items-center">
        <h2 class="m-0">{{ t('projectMembers.title') }}</h2>
        <GTButton v-if="canManage" @click="showInvite = true">
          {{ t('projectMembers.invite') }}
        </GTButton>
      </header>
      <p class="m-0">{{ t('projectMembers.intro') }}</p>

      <GTAlert v-if="error || !data" variant="error" :heading="t('members.loadFailed')">
        <GTButton size="sm" variant="secondary" @click="refresh()">
          {{ t('brands.retry') }}
        </GTButton>
      </GTAlert>
      <GTAlert v-if="changeError" variant="error" :heading="changeError" />
      <GTTable
        v-if="rows.length"
        :caption="t('projectMembers.title')"
        :columns="[
          { key: 'name', label: t('members.colMember') },
          { key: 'email', label: t('members.colEmail') },
          { key: 'role', label: t('members.colRole') },
          { key: 'via', label: t('projectMembers.colVia') },
          ...(canManage
            ? [{ key: 'actions', label: t('members.colActions'), labelHidden: true }]
            : []),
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
        <template #cell-actions="{ row }">
          <span v-if="row.own" class="flex flex-wrap gap-2 items-center">
            <GTSelect
              :model-value="String(row.own)"
              :aria-label="t('memberDetail.roleOn', { name: String(row.name) })"
              :options="roleOptions"
              :disabled="saving"
              @update:model-value="(r: string) => changeRole(String(row.id), r)"
            />
            <GTButton
              variant="secondary"
              size="sm"
              :disabled="saving"
              @click="removing = String(row.id)"
            >
              {{ t('projectMembers.remove') }}<span class="visually-hidden">, {{ row.name }}</span>
            </GTButton>
          </span>
        </template>
      </GTTable>
    </section>

    <PendingInvitations
      v-if="canManage && data?.pending.length"
      :invitations="data.pending"
      :resend="sendInvitation"
      :cancel="cancel"
      :refresh="refresh"
    />

    <InviteMemberModal
      v-model:open="showInvite"
      :title="t('projectMembers.invite')"
      descriptions="projectMembers.roleDescriptions"
      :loading="inviting"
      :error="inviteError"
      @submit="invite"
    />

    <GTConfirmDialog
      :open="removing !== null"
      :title="t('projectMembers.removeTitle')"
      :message="t('projectMembers.confirmRemove')"
      :confirm-label="t('projectMembers.remove')"
      :cancel-label="t('app.cancel')"
      :close-label="t('app.close')"
      destructive
      :loading="saving"
      @confirm="confirmRemove"
      @update:open="(v: boolean) => !v && (removing = null)"
    />
  </div>
</template>
