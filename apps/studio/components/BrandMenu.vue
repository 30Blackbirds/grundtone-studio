<script setup lang="ts">
  // What can be done to a whole brand. Only shown to people who may do it.
  const props = defineProps<{
    brand: { id: string; name: string; client: { id: string; name: string } | null }
    team: string
    unsaved: boolean
    canCopy: boolean
    /** In the team, so its clients are there to choose from. */
    canMove: boolean
    /** The answer tells if another brand has the name, so it takes a role in the team. */
    canRename: boolean
    canDelete: boolean
  }>()
  const emit = defineEmits<{ renamed: []; moved: []; copied: [slug: string]; deleted: [] }>()
  const { t } = useI18n()

  const open = ref<string>()
  const items = computed(() => [
    ...(props.canRename ? [{ label: t('brandMenu.rename.action'), value: 'rename' }] : []),
    ...(props.canMove ? [{ label: t('brandMenu.client.action'), value: 'client' }] : []),
    ...(props.canCopy ? [{ label: t('brandMenu.copy.action'), value: 'copy' }] : []),
    ...(props.canDelete
      ? [{ label: t('brandMenu.delete.action'), value: 'delete', danger: true }]
      : []),
  ])
</script>

<template>
  <GTOverflowMenu v-if="items.length" :items="items" align="left" @select="open = $event.value">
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
  <MoveBrand
    :brand="brand"
    :team="team"
    :open="open === 'client'"
    @update:open="open = undefined"
    @moved="emit('moved')"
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
