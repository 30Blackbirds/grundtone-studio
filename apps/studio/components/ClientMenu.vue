<script setup lang="ts">
  import { CLIENT_NAME_MAX } from '~~/lib/limits'
  import { serverErrorText } from '~~/lib/server-errors'

  // What can be done to a client. Only shown to people who may do it.
  const props = defineProps<{
    client: { id: string; name: string }
    orgId: string
    canDelete: boolean
  }>()
  const emit = defineEmits<{ changed: [] }>()
  const { t } = useI18n()
  const toast = useToast()

  const open = ref<string>()
  const name = ref('')
  const nameError = ref('')
  const error = ref<string | null>(null)
  const busy = ref(false)
  watch(name, () => (nameError.value = ''))

  const items = computed(() => [
    { label: t('clients.rename.action'), value: 'rename' },
    ...(props.canDelete
      ? [{ label: t('clients.delete.action'), value: 'delete', danger: true }]
      : []),
  ])
  function choose({ value }: { value?: string }) {
    name.value = props.client.name
    nameError.value = ''
    error.value = null
    open.value = value
  }

  async function send(method: 'PATCH' | 'DELETE', done: string, failed: string) {
    busy.value = true
    error.value = null
    try {
      await $fetch(`/api/orgs/${props.orgId}/clients/${props.client.id}`, {
        method,
        ...(method === 'PATCH' && { body: { name: name.value } }),
      })
      open.value = undefined
      toast.success(done)
      emit('changed')
    } catch (err) {
      const code = (err as { data?: { data?: { code?: string } } }).data?.data?.code
      if (code === 'client_name_taken') nameError.value = t('errors.client_name_taken')
      else error.value = serverErrorText(t, err, failed)
    } finally {
      busy.value = false
    }
  }
  function rename() {
    if (!name.value.trim()) nameError.value = t('clients.nameMissing')
    else return send('PATCH', t('clients.rename.done'), 'clients.rename.failed')
  }
  const remove = () =>
    send('DELETE', t('clients.delete.done', { name: props.client.name }), 'clients.delete.failed')
</script>

<template>
  <GTOverflowMenu
    :items="items"
    :aria-label="t('clients.actions', { name: client.name })"
    @select="choose"
  />
  <GTModal
    :open="open === 'rename'"
    :title="t('clients.rename.title', { name: client.name })"
    :close-label="t('app.close')"
    @update:open="open = undefined"
  >
    <form class="flex flex-col gap-4" novalidate @submit.prevent="rename">
      <GTInput
        v-model="name"
        :label="t('clients.name')"
        :error-text="nameError"
        :maxlength="CLIENT_NAME_MAX"
        autocomplete="off"
        required
        block
      />
      <GTAlert v-if="error" variant="error" :heading="error" />
      <div class="flex gap-3 justify-end">
        <GTButton type="button" variant="secondary" @click="open = undefined">
          {{ t('app.cancel') }}
        </GTButton>
        <GTButton type="submit" :loading="busy">{{ t('app.save') }}</GTButton>
      </div>
    </form>
  </GTModal>
  <GTConfirmDialog
    :open="open === 'delete'"
    :title="t('clients.delete.title', { name: client.name })"
    :confirm-label="t('clients.delete.action')"
    :cancel-label="t('app.cancel')"
    :close-label="t('app.close')"
    :loading="busy"
    destructive
    @confirm="remove"
    @update:open="open = undefined"
  >
    <p class="m-0">{{ t('clients.delete.body') }}</p>
    <GTAlert v-if="error" variant="error" :heading="error" />
  </GTConfirmDialog>
</template>
