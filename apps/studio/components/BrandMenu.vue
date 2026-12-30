<script setup lang="ts">
  // What can be done to a whole brand. Only shown to people who may do it.
  const props = defineProps<{
    brand: { id: string; name: string }
    team: string
    unsaved: boolean
    canCopy: boolean
    canDelete: boolean
  }>()
  const emit = defineEmits<{ renamed: []; copied: [slug: string]; deleted: [] }>()
  const { t } = useI18n()

  const open = ref<string>()
  const items = computed(() => [
    { label: t('brandMenu.rename.action'), value: 'rename' },
    ...(props.canCopy ? [{ label: t('brandMenu.copy.action'), value: 'copy' }] : []),
    ...(props.canDelete
      ? [{ label: t('brandMenu.delete.action'), value: 'delete', danger: true }]
      : []),
  ])
</script>

<template>
  <GTOverflowMenu :items="items" align="left" @select="open = $event.value">
    <template #trigger>
      <span>{{ t('brandMenu.open') }}</span>
      <GTIcon name="chevron-down" size="sm" />
    </template>
  </GTOverflowMenu>
  <RenameBrand
    :brand="brand"
    :open="open === 'rename'"
    @update:open="open = undefined"
    @renamed="emit('renamed')"
  />
  <CopyBrand
    :brand="brand"
    :team="team"
    :unsaved="unsaved"
    :open="open === 'copy'"
    @update:open="open = undefined"
    @copied="emit('copied', $event)"
  />
  <DeleteBrand
    :brand="brand"
    :open="open === 'delete'"
    @update:open="open = undefined"
    @deleted="emit('deleted')"
  />
</template>
