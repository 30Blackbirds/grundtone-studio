<script setup lang="ts">
  import { GIVEN_ROLES, ROLES, type Role } from '~~/utils/roles'

  // One dialog for an invitation to a team and to one brand. With `clients` or `brands`
  // it also asks how much of the team the invitation is for.
  interface Named {
    id: string
    name: string
  }
  export interface Invite {
    email: string
    role: Role
    clientIds?: string[]
    projectIds?: string[]
  }

  const props = defineProps<{
    open: boolean
    title: string
    /** Where the descriptions of the roles are: for a team, or for a brand. */
    descriptions: 'members.roleDescriptions' | 'projectMembers.roleDescriptions'
    clients?: Named[]
    brands?: Named[]
    loading?: boolean
    error?: string | null
  }>()

  const emit = defineEmits<{
    'update:open': [value: boolean]
    submit: [invite: Invite]
  }>()

  const { t } = useI18n()

  type Scope = 'team' | 'clients' | 'brands'
  const email = ref('')
  const role = ref<Role>('editor')
  const scope = ref<Scope>('team')
  const chosen = ref<string[]>([])
  const sure = ref(false)
  const nothingChosen = ref(false)

  // Reset per open so a cancelled invite doesn't leak into the next one.
  watch(
    () => props.open,
    (open) => {
      if (!open) return
      email.value = ''
      role.value = 'editor'
      scope.value = 'team'
    },
  )
  watch(scope, () => {
    chosen.value = []
    nothingChosen.value = false
    if (scope.value !== 'team' && role.value === 'owner') role.value = 'editor'
  })
  watch([role, () => props.open], () => (sure.value = false))

  const scopes = computed(() => [
    { value: 'team', label: t('invite.scope.team') },
    ...(props.clients?.length ? [{ value: 'clients', label: t('invite.scope.clients') }] : []),
    ...(props.brands?.length ? [{ value: 'brands', label: t('invite.scope.brands') }] : []),
  ])
  const choices = computed(() => (scope.value === 'clients' ? props.clients : props.brands) ?? [])
  const roles = computed(() =>
    [...(scope.value === 'team' ? ROLES : GIVEN_ROLES)].map((value) => ({
      value,
      label: t(`members.roles.${value}`),
    })),
  )
  const description = computed(() =>
    t(
      `${scope.value === 'team' ? props.descriptions : 'projectMembers.roleDescriptions'}.${role.value}`,
    ),
  )
  const needsSure = computed(() => role.value === 'owner')

  function submit() {
    if (scope.value !== 'team' && !chosen.value.length) {
      nothingChosen.value = true
      return
    }
    emit('submit', {
      email: email.value,
      role: role.value,
      ...(scope.value === 'clients' && { clientIds: chosen.value }),
      ...(scope.value === 'brands' && { projectIds: chosen.value }),
    })
  }

  function close() {
    if (props.loading) return
    emit('update:open', false)
  }
</script>

<template>
  <GTModal :open="open" :title="title" :persistent="loading" @update:open="close" @close="close">
    <form id="invite-member-form" class="flex flex-col gap-4" @submit.prevent="submit">
      <GTInput
        v-model="email"
        type="email"
        :label="t('auth.email')"
        required
        autocomplete="email"
      />
      <template v-if="scopes.length > 1">
        <GTRadioGroup
          :model-value="scope"
          :label="t('invite.scope.label')"
          :options="scopes"
          @update:model-value="scope = $event as Scope"
        />
        <GTCheckboxGroup
          v-if="scope !== 'team'"
          :model-value="chosen"
          :label="t(`invite.scope.${scope}`)"
          :help-text="scope === 'clients' ? t('invite.scope.clientsHelp') : undefined"
          :error-text="nothingChosen && !chosen.length ? t('invite.scope.nothing') : undefined"
          :options="choices.map((c) => ({ value: c.id, label: c.name }))"
          @update:model-value="chosen = $event"
        />
      </template>
      <GTSelect v-model="role" :label="t('invite.role')" :options="roles" />
      <p class="text-tertiary text-sm m-0">{{ description }}</p>
      <GTCheckbox v-if="needsSure" v-model="sure" :label="t('invite.ownerSure')" />
      <GTAlert v-if="error" variant="error" :heading="error" />
    </form>
    <template #footer>
      <div class="flex gap-3 justify-end">
        <GTButton type="button" variant="secondary" :disabled="loading" @click="close">
          {{ t('app.cancel') }}
        </GTButton>
        <GTButton
          type="submit"
          form="invite-member-form"
          :loading="loading"
          :disabled="needsSure && !sure"
        >
          {{ t('invite.send') }}
        </GTButton>
      </div>
    </template>
  </GTModal>
</template>
