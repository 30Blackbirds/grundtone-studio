<script setup lang="ts">
  import { ownsIdentity } from '~~/lib/account-identity'
  import { organization } from '~~/lib/auth-client'
  import { orgWrites } from '~~/lib/org-writes'

  definePageMeta({ layout: 'app' })

  const { t } = useI18n()
  const route = useRoute()
  const router = useRouter()
  const slug = computed(() => route.params.slug as string)

  const { activeOrg, isOwner, canManageOrgMembers } = useOrgContext()

  const canAccess = computed(() => canManageOrgMembers.value)
  // Studio has no way yet to rename a team it keeps itself, only the separate
  // sign-in service has. A field that always fails is worse than none.
  const authMode = useAuthMode()
  const canRename = computed(() => !ownsIdentity(authMode.value))

  const orgName = ref(activeOrg.value?.name ?? '')
  const orgSlug = ref(slug.value)
  const saving = ref(false)
  const saveError = ref<string | null>(null)

  const toast = useToast()
  const deleteOpen = ref(false)
  const deleteConfirm = ref('')
  const deleting = ref(false)
  const deleteError = ref<string | null>(null)

  watchEffect(() => {
    orgName.value = activeOrg.value?.name ?? ''
    orgSlug.value = slug.value
  })

  async function save() {
    if (!activeOrg.value?.id || !canAccess.value) return
    saving.value = true
    saveError.value = null
    const res = await organization.update({
      organizationId: activeOrg.value.id,
      data: { name: orgName.value, slug: orgSlug.value },
    })
    saving.value = false
    if (res.error) {
      saveError.value = res.error.message ?? t('orgSettings.error')
      return
    }
    toast.success(t('orgSettings.saved'))
    if (orgSlug.value !== slug.value) {
      await router.replace(`/orgs/${orgSlug.value}/settings`)
    }
  }

  function askToDelete() {
    deleteConfirm.value = ''
    deleteError.value = null
    deleteOpen.value = true
  }

  async function deleteOrg() {
    if (!activeOrg.value?.id || !isOwner.value) return
    if (deleteConfirm.value !== slug.value) return
    deleting.value = true
    deleteError.value = null
    const res = await orgWrites.delete(activeOrg.value.id)
    deleting.value = false
    if (res.error) {
      deleteError.value = res.error.message ?? t('orgSettings.deleteError')
      return
    }
    await navigateTo('/dashboard')
  }
</script>

<template>
  <section class="p-6 flex flex-col gap-8">
    <GTPageHeader :title="t('orgSettings.title')" />

    <GTAlert v-if="!canAccess" variant="info" :heading="t('orgSettings.restrictedHeading')">
      {{ t('orgSettings.restrictedBody') }}
    </GTAlert>

    <template v-else>
      <section class="settings-part">
        <h2 class="m-0">{{ t('orgSettings.nameHeading') }}</h2>
        <form v-if="canRename" class="flex flex-col gap-4" @submit.prevent="save">
          <GTInput v-model="orgName" :label="t('orgSettings.nameLabel')" required block />
          <GTInput
            v-model="orgSlug"
            :label="t('orgSettings.slugLabel')"
            :help-text="t('orgSettings.slugHelp')"
            required
            pattern="[a-z0-9-]+"
            block
          />
          <GTAlert v-if="saveError" variant="error" :heading="saveError" />
          <div>
            <GTButton
              type="submit"
              :loading="saving"
              :disabled="orgName === activeOrg?.name && orgSlug === slug"
            >
              {{ t('app.save') }}
            </GTButton>
          </div>
        </form>
        <template v-else>
          <GTSummaryList>
            <GTSummaryItem :label="t('orgSettings.nameLabel')">{{ activeOrg?.name }}</GTSummaryItem>
            <GTSummaryItem :label="t('orgSettings.slugLabel')">{{ slug }}</GTSummaryItem>
          </GTSummaryList>
          <p class="m-0">{{ t('orgSettings.renameLater') }}</p>
        </template>
      </section>

      <section v-if="isOwner" class="settings-part">
        <h2 class="m-0">{{ t('orgSettings.deleteTitle') }}</h2>
        <p class="m-0">{{ t('orgSettings.deleteBody') }}</p>
        <div>
          <GTButton variant="negative" @click="askToDelete">
            {{ t('orgSettings.deleteSubmit') }}
          </GTButton>
        </div>
      </section>

      <GTConfirmDialog
        v-model:open="deleteOpen"
        :title="t('orgSettings.deleteAsk', { name: activeOrg?.name ?? slug })"
        :confirm-label="t('orgSettings.deleteSubmit')"
        :cancel-label="t('app.cancel')"
        :close-label="t('app.close')"
        :confirm-disabled="deleteConfirm !== slug"
        :loading="deleting"
        destructive
        @confirm="deleteOrg"
      >
        <div class="flex flex-col gap-4">
          <p class="m-0">{{ t('orgSettings.deleteBody') }}</p>
          <GTInput
            v-model="deleteConfirm"
            :label="t('orgSettings.deleteConfirm', { slug })"
            autocomplete="off"
            block
          />
          <GTAlert v-if="deleteError" variant="error" :heading="deleteError" />
        </div>
      </GTConfirmDialog>
    </template>
  </section>
</template>

<style scoped>
  .settings-part {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    max-width: 40rem;
  }
</style>
