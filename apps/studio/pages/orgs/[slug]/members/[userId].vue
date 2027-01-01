<script setup lang="ts">
  import { ownsIdentity } from '~~/lib/account-identity'
  import { orgWrites } from '~~/lib/org-writes'
  import { serverErrorText } from '~~/lib/server-errors'
  import type { BrandsPayload } from '~~/server/lib/brands'
  import type { Person, PersonBrand } from '~~/server/lib/people'
  import { dayOnly } from '~~/utils/relative-time'
  import { ROLES, type Role } from '~~/utils/roles'

  definePageMeta({ layout: 'app' })

  const { t, locale } = useI18n()
  const route = useRoute()
  const router = useRouter()
  const toast = useToast()
  const slug = computed(() => route.params.slug as string)
  const userId = computed(() => route.params.userId as string)
  const { activeOrg, isOwner, refreshActiveMember } = useOrgContext()
  const authMode = useAuthMode()

  interface LiveKey {
    id: string
    name: string
    prefix: string
    brandName: string | null
    brandSlug: string | null
  }
  type Detail = Omit<Person, 'brands'> & {
    brands: PersonBrand[]
    liveKeys: LiveKey[]
    canGiveReach: boolean
  }

  const { data, error, refresh } = await useAsyncData(
    () => `person-${slug.value}-${userId.value}`,
    async () => {
      const id = activeOrg.value?.id
      if (!id) return null
      const person = await ($fetch as (url: string) => Promise<Detail>)(
        `/api/orgs/${encodeURIComponent(id)}/people/${encodeURIComponent(userId.value)}`,
      )
      const list = isOwner.value
        ? await $fetch<BrandsPayload>('/api/brands', { query: { organizationSlug: slug.value } })
        : { clients: [], brands: [] }
      return { person, list }
    },
    { default: () => null, watch: [() => activeOrg.value?.id, isOwner] },
  )
  const person = computed(() => data.value?.person ?? null)
  const name = computed(
    () => person.value?.name || person.value?.email || t('projectMembers.unknown'),
  )

  // '' stands for no role in the team: only the clients and brands below.
  const NONE = ''
  const chosen = ref<Role | typeof NONE>(NONE)
  watch(person, (p) => (chosen.value = p?.role ?? NONE), { immediate: true })
  const dirty = computed(
    () => person.value !== null && chosen.value !== (person.value.role ?? NONE),
  )
  const hasOwnReach = computed(
    () =>
      !!person.value && (person.value.clients.length > 0 || person.value.brands.some((b) => b.own)),
  )
  const roleOptions = computed(() => [
    ...[...ROLES].reverse().map((value) => ({
      value,
      label: t(`members.roles.${value}`),
      hint: t(`members.roleDescriptions.${value}`),
    })),
    ...(person.value?.canGiveReach
      ? [
          {
            value: NONE,
            label: t('memberDetail.onlySome'),
            hint: t(hasOwnReach.value ? 'memberDetail.onlySomeHint' : 'memberDetail.onlySomeFirst'),
            disabled: !hasOwnReach.value,
          },
        ]
      : []),
  ])

  const saving = ref(false)
  const saveError = ref<string | null>(null)
  const makeOwnerOpen = ref(false)

  function submitRole() {
    if (!dirty.value) return
    if (chosen.value === 'owner') makeOwnerOpen.value = true
    else return saveRole()
  }

  async function saveRole() {
    if (!activeOrg.value?.id || !person.value) return
    saving.value = true
    saveError.value = null
    const res = await orgWrites.updateMemberRole(
      activeOrg.value.id,
      person.value.memberId,
      chosen.value || null,
    )
    saving.value = false
    makeOwnerOpen.value = false
    if (res.error) {
      saveError.value = serverErrorText(t, res.error, 'memberDetail.saveError')
      return
    }
    toast.success(t('toasts.roleChanged'))
    await Promise.all([refresh(), refreshActiveMember()])
  }

  // Not in better-auth mode: there the service keeps who owns the team.
  const canTransfer = computed(
    () =>
      ownsIdentity(authMode.value) &&
      isOwner.value &&
      !!person.value?.role &&
      person.value.role !== 'owner' &&
      !person.value.disabled,
  )
  const transferOpen = ref(false)
  const transferring = ref(false)
  const transferError = ref<string | null>(null)

  async function confirmTransfer() {
    if (!activeOrg.value?.id) return
    transferring.value = true
    transferError.value = null
    const res = await orgWrites.transferOwnership(activeOrg.value.id, userId.value)
    transferring.value = false
    if (res.error) {
      transferError.value = serverErrorText(t, res.error, 'memberDetail.transferError')
      return
    }
    transferOpen.value = false
    toast.success(t('toasts.ownershipTransferred'))
    // No longer an owner, who alone may be on another person's page.
    await refreshActiveMember()
    await router.push(`/orgs/${slug.value}/members`)
  }

  const removeOpen = ref(false)
  const removing = ref(false)
  const removeError = ref<string | null>(null)

  async function confirmRemove() {
    if (!activeOrg.value?.id || !person.value) return
    removing.value = true
    removeError.value = null
    const res = await orgWrites.removeMember(activeOrg.value.id, person.value.memberId)
    removing.value = false
    if (res.error) {
      removeError.value = serverErrorText(t, res.error, 'memberDetail.removeError')
      return
    }
    removeOpen.value = false
    toast.success(t('toasts.memberRemoved'))
    await router.push(`/orgs/${slug.value}/members`)
  }
</script>

<template>
  <section class="p-6 flex flex-col gap-8">
    <div>
      <PageBackLink :to="`/orgs/${slug}/members`" :label="t('nav.people')" />
      <GTPageHeader
        class="mt-4"
        :title="person ? name : error ? t('nav.people') : t('memberDetail.loading')"
      />
    </div>

    <GTAlert
      v-if="error"
      variant="error"
      :heading="
        t(
          [403, 404].includes(error.statusCode ?? 0)
            ? 'memberDetail.notFound'
            : 'members.loadFailed',
        )
      "
    >
      <GTButton size="sm" variant="secondary" @click="refresh()">{{ t('brands.retry') }}</GTButton>
    </GTAlert>

    <template v-else-if="person && data && activeOrg">
      <GTSummaryList>
        <GTSummaryItem :label="t('members.colEmail')">
          <span class="person__text">{{ person.email ?? '–' }}</span>
        </GTSummaryItem>
        <GTSummaryItem :label="t('memberDetail.organizationRole')">
          {{ person.role ? t(`members.roles.${person.role}`) : t('memberDetail.onlySome') }}
        </GTSummaryItem>
        <GTSummaryItem :label="t('memberDetail.added')">
          {{ person.joinedAt ? dayOnly(new Date(person.joinedAt), locale) : '–' }}
        </GTSummaryItem>
      </GTSummaryList>
      <GTAlert v-if="person.disabled" variant="info" :heading="t('members.disabled')">
        <p class="m-0">{{ t('memberDetail.disabledBody') }}</p>
      </GTAlert>

      <section v-if="isOwner" class="person-part">
        <h2 class="m-0">{{ t('memberDetail.organizationRole') }}</h2>
        <p v-if="person.fromCompany" class="m-0">{{ t('memberDetail.fromCompany') }}</p>
        <form class="flex flex-col gap-4" @submit.prevent="submitRole">
          <GTRadioGroup
            :model-value="chosen"
            :label="t('memberDetail.chooseRole')"
            :options="roleOptions"
            @update:model-value="chosen = $event as Role | ''"
          />
          <GTAlert v-if="saveError" variant="error" :heading="saveError" />
          <div>
            <GTButton type="submit" :disabled="!dirty" :loading="saving">
              {{ t('memberDetail.save') }}
            </GTButton>
          </div>
        </form>
      </section>
      <p v-else-if="person.role" class="m-0">
        {{ t(`members.roleDescriptions.${person.role}`) }}
      </p>

      <div class="person-part person-part--wide">
        <PersonReach
          :org-id="activeOrg.id"
          :person="person"
          :can-manage="isOwner"
          :can-give-clients="person.canGiveReach"
          :all-clients="data.list.clients"
          :all-brands="data.list.brands"
          :refresh="refresh"
        />
      </div>

      <section v-if="canTransfer" class="person-part">
        <h2 class="m-0">{{ t('memberDetail.transferHeading') }}</h2>
        <p class="m-0">{{ t('memberDetail.confirmTransfer', { name }) }}</p>
        <div>
          <GTButton variant="secondary" @click="transferOpen = true">
            {{ t('memberDetail.transferAction') }}
          </GTButton>
        </div>
      </section>

      <section v-if="isOwner" class="person-part">
        <h2 class="m-0">{{ t('memberDetail.removeHeading') }}</h2>
        <p class="m-0">{{ t('memberDetail.removeBody') }}</p>
        <div>
          <GTButton variant="negative" @click="removeOpen = true">
            {{ t('memberDetail.removeAction') }}
          </GTButton>
        </div>
      </section>

      <GTConfirmDialog
        v-model:open="makeOwnerOpen"
        :title="t('memberDetail.makeOwnerTitle', { name })"
        :message="t('memberDetail.makeOwnerBody')"
        :confirm-label="t('memberDetail.makeOwner')"
        :cancel-label="t('app.cancel')"
        :close-label="t('app.close')"
        :loading="saving"
        @confirm="saveRole"
      />

      <GTConfirmDialog
        v-model:open="transferOpen"
        :title="t('memberDetail.transferTitle', { name })"
        :confirm-label="t('memberDetail.transferAction')"
        :cancel-label="t('app.cancel')"
        :close-label="t('app.close')"
        :loading="transferring"
        @confirm="confirmTransfer"
      >
        <p class="m-0">{{ t('memberDetail.confirmTransfer', { name }) }}</p>
        <GTAlert v-if="transferError" variant="error" :heading="transferError" class="mt-3" />
      </GTConfirmDialog>

      <GTConfirmDialog
        v-model:open="removeOpen"
        :title="t('memberDetail.removeTitle', { name })"
        :confirm-label="t('memberDetail.removeAction')"
        :cancel-label="t('app.cancel')"
        :close-label="t('app.close')"
        destructive
        :loading="removing"
        @confirm="confirmRemove"
      >
        <p class="m-0">{{ t('memberDetail.removeBody') }}</p>
        <template v-if="person.liveKeys.length">
          <p class="mt-3 mb-2">{{ t('memberDetail.liveKeys') }}</p>
          <ul class="m-0">
            <li v-for="key in person.liveKeys" :key="key.id">
              {{ key.name }} <code>{{ key.prefix }}</code>
              <template v-if="key.brandName">, {{ key.brandName }}</template>
            </li>
          </ul>
        </template>
        <GTAlert v-if="removeError" variant="error" :heading="removeError" class="mt-3" />
      </GTConfirmDialog>
    </template>
  </section>
</template>

<style scoped>
  /* A reading width for each part of the page; the utilities have no max-width. */
  .person-part {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    max-width: 48rem;
  }

  .person-part--wide {
    gap: 2rem;
  }
</style>
