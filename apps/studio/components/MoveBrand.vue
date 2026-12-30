<script setup lang="ts">
  import { serverErrorText } from '~~/lib/server-errors'
  import type { BrandsPayload } from '~~/server/lib/brands'
  import { chosenClient, pickOf } from '~~/utils/client-choice'

  const props = defineProps<{
    brand: { id: string; name: string; client: { id: string; name: string } | null }
    team: string
    open: boolean
  }>()
  const emit = defineEmits<{ 'update:open': [open: boolean]; moved: [] }>()
  const { t } = useI18n()
  const toast = useToast()

  const clients = ref<BrandsPayload['clients'] | null>(null)
  const pick = ref(pickOf(null))
  const nameError = ref('')
  const error = ref<string | null>(null)
  const saving = ref(false)
  watch(pick, () => (nameError.value = ''))

  async function load() {
    clients.value = null
    error.value = null
    try {
      const team = await $fetch<BrandsPayload>('/api/brands', {
        query: { organizationSlug: props.team },
      })
      pick.value = pickOf(props.brand.client?.id)
      clients.value = team.clients
    } catch {
      error.value = t('clients.loadFailed')
    }
  }
  watch(
    () => props.open,
    (open) => open && load(),
  )

  async function save() {
    const client = chosenClient(pick.value)
    if (client === undefined) {
      nameError.value = t('clients.nameMissing')
      return
    }
    saving.value = true
    error.value = null
    try {
      const moved = await $fetch<{ client: { name: string } | null }>(
        `/api/projects/${props.brand.id}/client`,
        { method: 'PUT', body: { client } },
      )
      emit('update:open', false)
      emit('moved')
      toast.success(
        moved.client
          ? t('brandMenu.client.done', { name: props.brand.name, client: moved.client.name })
          : t('brandMenu.client.doneNone', { name: props.brand.name }),
      )
    } catch (err) {
      error.value = serverErrorText(t, err, 'brandMenu.client.failed')
    } finally {
      saving.value = false
    }
  }
</script>

<template>
  <GTModal
    :open="open"
    :title="t('brandMenu.client.title', { name: brand.name })"
    :close-label="t('app.close')"
    @update:open="emit('update:open', $event)"
  >
    <form class="flex flex-col gap-4" novalidate @submit.prevent="save">
      <template v-if="clients">
        <ClientPicker v-model="pick" :clients="clients" :name-error="nameError" />
        <p class="m-0">{{ t('brandMenu.client.body') }}</p>
      </template>
      <GTAlert v-if="error" variant="error" :heading="error">
        <GTButton v-if="!clients" type="button" size="sm" variant="secondary" @click="load">
          {{ t('brands.retry') }}
        </GTButton>
      </GTAlert>
      <div class="flex gap-3 justify-end">
        <GTButton type="button" variant="secondary" @click="emit('update:open', false)">
          {{ t('app.cancel') }}
        </GTButton>
        <GTButton type="submit" :loading="saving" :disabled="!clients">
          {{ t('app.save') }}
        </GTButton>
      </div>
    </form>
  </GTModal>
</template>
