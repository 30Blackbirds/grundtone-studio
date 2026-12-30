<script setup lang="ts">
  import { createTeam } from '~~/lib/create-team'
  import { serverErrorText } from '~~/lib/server-errors'

  const open = defineModel<boolean>('open', { required: true })
  const { t } = useI18n()
  const { refreshOrgs } = useOrgContext()

  const name = ref('')
  const creating = ref(false)
  const error = ref<string | null>(null)

  async function create() {
    creating.value = true
    error.value = null
    const { data, error: failed } = await createTeam(name.value.trim())
    creating.value = false
    if (!data) {
      error.value = serverErrorText(t, failed, 'orgs.createError')
      return
    }
    open.value = false
    name.value = ''
    // The menu reads its own list of teams; without this the new one is missing
    // from it until the page is loaded again.
    await refreshOrgs()
    await navigateTo(`/orgs/${data.slug}`)
  }
</script>

<template>
  <GTModal
    :open="open"
    :title="t('orgs.new')"
    :close-label="t('app.close')"
    @update:open="open = $event"
  >
    <form id="create-org-form" class="flex flex-col gap-4" @submit.prevent="create">
      <GTInput v-model="name" :label="t('orgs.nameLabel')" :maxlength="200" block required />
      <GTAlert v-if="error" variant="error" :heading="error" />
    </form>
    <template #footer>
      <div class="flex gap-3 justify-end">
        <GTButton type="button" variant="secondary" @click="open = false">
          {{ t('app.cancel') }}
        </GTButton>
        <GTButton type="submit" form="create-org-form" :loading="creating" :disabled="!name.trim()">
          {{ t('app.create') }}
        </GTButton>
      </div>
    </template>
  </GTModal>
</template>
