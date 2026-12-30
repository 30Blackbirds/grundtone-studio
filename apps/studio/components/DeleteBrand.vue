<script setup lang="ts">
  import { serverErrorText } from '~~/lib/server-errors'

  const props = defineProps<{ brand: { id: string; name: string }; open: boolean }>()
  const emit = defineEmits<{ 'update:open': [open: boolean]; deleted: [] }>()
  const { t } = useI18n()
  const toast = useToast()

  const typed = ref('')
  const deleting = ref(false)
  const error = ref<string | null>(null)
  watch(
    () => props.open,
    () => {
      typed.value = ''
      error.value = null
    },
  )

  async function remove() {
    deleting.value = true
    error.value = null
    try {
      await $fetch(`/api/projects/${props.brand.id}`, {
        method: 'DELETE',
        body: { name: typed.value },
      })
    } catch (err) {
      // Somebody was faster: the brand is gone, which is what was asked for.
      if ((err as { statusCode?: number }).statusCode !== 404) {
        error.value = serverErrorText(t, err, 'brandMenu.delete.failed')
      }
    } finally {
      deleting.value = false
    }
    if (error.value) return
    toast.success(t('brandMenu.delete.done', { name: props.brand.name }))
    emit('update:open', false)
    emit('deleted')
  }
</script>

<template>
  <GTConfirmDialog
    :open="open"
    :title="t('brandMenu.delete.title', { name: brand.name })"
    :confirm-label="t('brandMenu.delete.action')"
    :cancel-label="t('app.cancel')"
    :close-label="t('app.close')"
    :confirm-disabled="typed.trim() !== brand.name"
    :loading="deleting"
    destructive
    @confirm="remove"
    @update:open="emit('update:open', $event)"
  >
    <div class="flex flex-col gap-4">
      <p class="m-0">{{ t('brandMenu.delete.apps') }}</p>
      <p class="m-0">{{ t('brandMenu.delete.body') }}</p>
      <GTInput
        v-model="typed"
        :label="t('brandMenu.delete.confirm', { name: brand.name })"
        autocomplete="off"
        block
      />
      <GTAlert v-if="error" variant="error" :heading="error" />
    </div>
  </GTConfirmDialog>
</template>
