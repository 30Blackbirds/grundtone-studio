<script setup lang="ts">
  import { CLIENT_NAME_MAX } from '~~/lib/limits'
  import { NEW_CLIENT, NO_CLIENT, type ClientPick } from '~~/utils/client-choice'

  const props = defineProps<{ clients: { id: string; name: string }[]; nameError?: string }>()
  const pick = defineModel<ClientPick>({ required: true })
  const { t } = useI18n()

  const options = computed(() => [
    { value: NO_CLIENT, label: t('clients.none') },
    ...props.clients.map((c) => ({ value: c.id, label: c.name })),
    { value: NEW_CLIENT, label: t('clients.new') },
  ])
</script>

<template>
  <GTSelect
    :model-value="pick.value"
    name="client"
    block
    :label="t('clients.label')"
    :help-text="t('clients.help')"
    :options="options"
    @update:model-value="pick = { ...pick, value: $event }"
  />
  <GTInput
    v-if="pick.value === NEW_CLIENT"
    :model-value="pick.name"
    name="client-name"
    :label="t('clients.name')"
    :error-text="nameError"
    :maxlength="CLIENT_NAME_MAX"
    autocomplete="off"
    required
    block
    @update:model-value="pick = { ...pick, name: $event }"
  />
</template>
