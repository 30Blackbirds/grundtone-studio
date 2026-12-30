<script setup lang="ts">
  import { BRAND_NAME_MAX } from '~~/lib/limits'
  import { serverErrorText } from '~~/lib/server-errors'

  const props = defineProps<{ brand: { id: string; name: string }; open: boolean }>()
  const emit = defineEmits<{ 'update:open': [open: boolean]; renamed: [] }>()
  const { t } = useI18n()
  const toast = useToast()

  const name = ref('')
  const nameError = ref('')
  const error = ref<string | null>(null)
  const saving = ref(false)
  watch(name, () => (nameError.value = ''))
  watch(
    () => props.open,
    (open) => {
      if (!open) return
      name.value = props.brand.name
      nameError.value = ''
      error.value = null
    },
  )

  async function save() {
    if (!name.value.trim()) {
      nameError.value = t('newBrand.nameMissing')
      return
    }
    saving.value = true
    error.value = null
    try {
      await $fetch(`/api/projects/${props.brand.id}`, {
        method: 'PATCH',
        body: { name: name.value },
      })
      emit('update:open', false)
      emit('renamed')
      toast.success(t('brandMenu.rename.done'))
    } catch (err) {
      const failed = err as { statusCode?: number; data?: { data?: { code?: string } } }
      if (failed.data?.data?.code === 'name_taken') nameError.value = t('errors.name_taken')
      else if (failed.statusCode === 404) error.value = t('brandMenu.gone')
      else error.value = serverErrorText(t, err, 'brandMenu.rename.failed')
    } finally {
      saving.value = false
    }
  }
</script>

<template>
  <GTModal
    :open="open"
    :title="t('brandMenu.rename.title', { name: brand.name })"
    :close-label="t('app.close')"
    @update:open="emit('update:open', $event)"
  >
    <form class="flex flex-col gap-4" novalidate @submit.prevent="save">
      <GTInput
        v-model="name"
        :label="t('newBrand.name')"
        :help-text="t('brandMenu.rename.help')"
        :error-text="nameError"
        :maxlength="BRAND_NAME_MAX"
        autocomplete="off"
        required
        block
      />
      <GTAlert v-if="error" variant="error" :heading="error" />
      <div class="flex gap-3 justify-end">
        <GTButton type="button" variant="secondary" @click="emit('update:open', false)">
          {{ t('app.cancel') }}
        </GTButton>
        <GTButton type="submit" :loading="saving">{{ t('app.save') }}</GTButton>
      </div>
    </form>
  </GTModal>
</template>
