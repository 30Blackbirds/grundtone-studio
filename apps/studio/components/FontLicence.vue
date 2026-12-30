<script setup lang="ts">
  const accepted = defineModel<boolean>({ required: true })
  const { t } = useI18n()
</script>

<template>
  <!-- 🔴 The words of the declaration are fixed by legal, and stand alone in the
       label: help and link are outside it, because a long text at a checkbox is
       not read. Its two parts, the right to use the font AND to let it be sent to
       visitors, must never be merged or shortened. A desktop licence gives the
       first, so the second carries the declaration. -->
  <GTCheckbox v-model="accepted" :label="t('brandAssets.license')" />
  <p class="text-secondary text-sm m-0">
    {{ t('brandAssets.licenseHelp') }}
    <NuxtLink to="/legal">{{ t('brandAssets.licenseMore') }}</NuxtLink>
  </p>
</template>
