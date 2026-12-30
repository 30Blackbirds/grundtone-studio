<script setup lang="ts">
  import { updateUser, useSession } from '~~/lib/auth-client'
  import { authErrorText } from '~~/lib/own-account-errors'

  const { t } = useI18n()
  const session = useSession()

  const name = ref(session.value.data?.user?.name ?? '')
  const pending = ref(false)
  const saved = ref(false)
  const error = ref<string | null>(null)

  watch(
    () => session.value.data?.user?.name,
    (v) => {
      if (v !== undefined) name.value = v ?? ''
    },
  )

  async function submit() {
    pending.value = true
    saved.value = false
    error.value = null
    const res = await updateUser({ name: name.value })
    pending.value = false
    if (res.error) {
      error.value = authErrorText(t, res.error, 'account.profile.error')
      return
    }
    saved.value = true
  }
</script>

<template>
  <form class="flex flex-col gap-4" @submit.prevent="submit">
    <GTInput
      v-model="name"
      block
      :label="t('account.profile.nameLabel')"
      required
      autocomplete="name"
    />
    <GTAlert v-if="saved" variant="success" :heading="t('account.profile.saved')" />
    <GTAlert v-if="error" variant="error" :heading="error" />
    <div>
      <GTButton type="submit" :loading="pending">{{ t('app.save') }}</GTButton>
    </div>
  </form>
</template>
