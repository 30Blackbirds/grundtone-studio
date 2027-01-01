<script setup lang="ts">
  import { orgWrites, orThrow } from '~~/lib/org-writes'
  import { serverErrorText } from '~~/lib/server-errors'
  import type { Person, PersonBrand } from '~~/server/lib/people'
  import { GIVEN_ROLES, ROLES, type GivenRole, type Role } from '~~/utils/roles'

  // Clients and single brands a person was given, and every brand they reach by it.
  interface Named {
    id: string
    name: string
  }
  const props = defineProps<{
    orgId: string
    person: Omit<Person, 'brands'> & { brands: PersonBrand[] }
    canManage: boolean
    canGiveClients: boolean
    allClients: Named[]
    allBrands: Named[]
    refresh: () => Promise<unknown>
  }>()

  const { t } = useI18n()
  const toast = useToast()
  const roleName = (role: Role) => t(`members.roles.${role}`)
  const options = (roles: readonly Role[]) =>
    roles.map((value) => ({ value, label: roleName(value) }))

  const busy = ref(false)
  const error = ref<string | null>(null)
  async function save(call: () => Promise<unknown>, done: string): Promise<boolean> {
    busy.value = true
    error.value = null
    let ok = true
    try {
      await call()
      toast.success(t(done))
    } catch (err) {
      ok = false
      error.value = serverErrorText(t, err, 'memberDetail.accessError')
    }
    await props.refresh()
    busy.value = false
    return ok
  }

  type Kind = 'client' | 'brand'
  const write = {
    client: (id: string, role: Role) =>
      orThrow(orgWrites.setClientRole(props.orgId, id, props.person.userId, role as GivenRole)),
    brand: (id: string, role: Role) =>
      orThrow(orgWrites.setBrandRole(id, props.person.userId, role)),
  }
  const take = {
    client: (id: string) =>
      orThrow(orgWrites.removeFromClient(props.orgId, id, props.person.userId)),
    brand: (id: string) => orThrow(orgWrites.removeFromBrand(id, props.person.userId)),
  }

  const addId = reactive<Record<Kind, string>>({ client: '', brand: '' })
  const addRole = reactive<Record<Kind, Role>>({ client: 'editor', brand: 'editor' })
  const free = computed<Record<Kind, Named[]>>(() => ({
    client: props.allClients.filter((c) => !props.person.clients.some((has) => has.id === c.id)),
    brand: props.allBrands.filter(
      (b) => !props.person.brands.some((has) => has.id === b.id && has.own),
    ),
  }))
  async function add(kind: Kind) {
    const id = addId[kind]
    if (!id) return
    if (await save(() => write[kind](id, addRole[kind]), 'toasts.accessGiven')) addId[kind] = ''
  }

  const taking = ref<(Named & { kind: Kind }) | null>(null)
  async function confirmTake() {
    const target = taking.value
    if (!target) return
    await save(() => take[target.kind](target.id), 'toasts.accessRemoved')
    taking.value = null
  }

  const sourceOf = (b: PersonBrand) =>
    b.source === 'client'
      ? t('projectMembers.viaClient', { client: b.clientName ?? '' })
      : t(b.source === 'team' ? 'projectMembers.viaTeam' : 'projectMembers.viaBrand')
</script>

<template>
  <GTAlert v-if="error" variant="error" :heading="error" />

  <section
    v-if="person.clients.length || (canManage && canGiveClients && allClients.length)"
    class="flex flex-col gap-4"
  >
    <h2 class="m-0">{{ t('memberDetail.clientsHeading') }}</h2>
    <p class="m-0">{{ t('memberDetail.clientsHelp') }}</p>
    <ul v-if="person.clients.length" class="brand-lines list-reset">
      <li v-for="c in person.clients" :key="c.id">
        <strong>{{ c.name }}</strong>
        <span v-if="!canManage">{{ roleName(c.role) }}</span>
        <span v-else class="flex flex-wrap gap-2 items-center">
          <GTSelect
            :model-value="c.role"
            :aria-label="t('memberDetail.roleOn', { name: c.name })"
            :options="options(GIVEN_ROLES)"
            :disabled="busy"
            @update:model-value="
              (r: string) => save(() => write.client(c.id, r as Role), 'toasts.roleChanged')
            "
          />
          <GTButton
            variant="secondary"
            size="sm"
            :disabled="busy"
            @click="taking = { ...c, kind: 'client' }"
          >
            {{ t('projectMembers.remove') }}<span class="visually-hidden">, {{ c.name }}</span>
          </GTButton>
        </span>
      </li>
    </ul>
    <form
      v-if="canManage && canGiveClients && free.client.length"
      class="add-line"
      @submit.prevent="add('client')"
    >
      <GTSelect
        v-model="addId.client"
        :label="t('memberDetail.addClient')"
        :placeholder="t('memberDetail.chooseClient')"
        :options="free.client.map((c) => ({ value: c.id, label: c.name }))"
      />
      <GTSelect
        v-model="addRole.client"
        :label="t('invite.role')"
        :options="options(GIVEN_ROLES)"
      />
      <GTButton type="submit" variant="secondary" :disabled="!addId.client || busy">
        {{ t('memberDetail.give') }}
      </GTButton>
    </form>
  </section>

  <section class="flex flex-col gap-4">
    <h2 class="m-0">{{ t('memberDetail.projectsHeading') }}</h2>
    <p v-if="!person.brands.length" class="m-0">{{ t('memberDetail.noProjects') }}</p>
    <ul v-else class="brand-lines list-reset">
      <li v-for="b in person.brands" :key="b.id">
        <span class="flex flex-wrap gap-2 items-center">
          <strong>{{ b.name }}</strong>
          <span class="text-tertiary text-sm">{{ roleName(b.role) }} · {{ sourceOf(b) }}</span>
        </span>
        <span v-if="canManage && b.own" class="flex flex-wrap gap-2 items-center">
          <GTSelect
            :model-value="b.own"
            :aria-label="t('memberDetail.roleOn', { name: b.name })"
            :options="options(ROLES)"
            :disabled="busy"
            @update:model-value="
              (r: string) => save(() => write.brand(b.id, r as Role), 'toasts.roleChanged')
            "
          />
          <GTButton
            variant="secondary"
            size="sm"
            :disabled="busy"
            @click="taking = { id: b.id, name: b.name, kind: 'brand' }"
          >
            {{ t('projectMembers.remove') }}<span class="visually-hidden">, {{ b.name }}</span>
          </GTButton>
        </span>
      </li>
    </ul>
    <form v-if="canManage && free.brand.length" class="add-line" @submit.prevent="add('brand')">
      <GTSelect
        v-model="addId.brand"
        :label="t('memberDetail.addBrand')"
        :placeholder="t('memberDetail.chooseBrand')"
        :options="free.brand.map((b) => ({ value: b.id, label: b.name }))"
      />
      <GTSelect v-model="addRole.brand" :label="t('invite.role')" :options="options(ROLES)" />
      <GTButton type="submit" variant="secondary" :disabled="!addId.brand || busy">
        {{ t('memberDetail.give') }}
      </GTButton>
    </form>
  </section>

  <GTConfirmDialog
    :open="taking !== null"
    :title="t('memberDetail.takeTitle', { name: taking?.name ?? '' })"
    :message="t(`memberDetail.takeBody.${taking?.kind ?? 'brand'}`)"
    :confirm-label="t('projectMembers.remove')"
    :cancel-label="t('app.cancel')"
    :close-label="t('app.close')"
    destructive
    :loading="busy"
    @confirm="confirmTake"
    @update:open="(v: boolean) => !v && (taking = null)"
  />
</template>

<style scoped>
  /* The select and its button on one line, lined up at the bottom where the select has a
     label above it: no utility aligns to flex-end and wraps. */
  .add-line {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 1rem;
  }
</style>
