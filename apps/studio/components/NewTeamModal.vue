<script setup lang="ts">
  import { orgWrites } from '~~/lib/org-writes'
  import { serverErrorText } from '~~/lib/server-errors'

  const open = defineModel<boolean>('open', { required: true })
  const { t } = useI18n()
  const { refreshOrgs } = useOrgContext()

  const name = ref('')
  const slug = ref('')
  const creating = ref(false)
  const error = ref<string | null>(null)

  async function create() {
    creating.value = true
    error.value = null
    const created = { name: name.value, slug: slug.value }
    const res = await orgWrites.create(created)
    creating.value = false
    if (res.error) {
      error.value = serverErrorText(t, res.error, 'orgs.createError')
      return
    }
    open.value = false
    name.value = ''
    slug.value = ''
    // The menu reads its own list of teams; without this the new one is missing
    // from it until the page is loaded again.
    await refreshOrgs()
    await navigateTo(`/orgs/${created.slug}`)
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
      <GTInput v-model="name" :label="t('orgs.nameLabel')" block required />
      <GTInput v-model="slug" :label="t('orgs.slugLabel')" block required pattern="[a-z0-9-]+" />
      <GTAlert v-if="error" variant="error" :heading="error" />
    </form>
    <template #footer>
      <div class="flex gap-3 justify-end">
        <GTButton type="button" variant="secondary" @click="open = false">
          {{ t('app.cancel') }}
        </GTButton>
        <GTButton type="submit" form="create-org-form" :loading="creating">
          {{ t('app.create') }}
        </GTButton>
      </div>
    </template>
  </GTModal>
</template>
