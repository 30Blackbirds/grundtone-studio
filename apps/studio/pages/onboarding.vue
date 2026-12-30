<script setup lang="ts">
  import { signOut } from '~~/lib/auth-client'
  import { createTeam } from '~~/lib/create-team'
  import { serverErrorText } from '~~/lib/server-errors'

  // The first visit: a person with no team names one, and goes on to its brands.
  // The rest of the way is shown there, so leaving halfway loses nothing.
  definePageMeta({ layout: 'auth' })

  const { t } = useI18n()
  const { data: features } = await useFetch<{ createOrganizations?: boolean }>('/api/features', {
    key: 'features',
  })
  // Only a clear "no" closes the way: the server decides either way.
  const mayCreateTeam = computed(() => features.value?.createOrganizations !== false)
  const title = computed(() => t(`onboarding.${mayCreateTeam.value ? 'team' : 'noTeam'}.title`))
  useHead({ title: () => `${title.value} · ${t('app.name')}` })

  const name = ref('')
  const creating = ref(false)
  const error = ref<string | null>(null)

  async function create() {
    creating.value = true
    error.value = null
    const { data, error: failed } = await createTeam(name.value.trim())
    if (!data) {
      creating.value = false
      error.value = serverErrorText(t, failed, 'orgs.createError')
      return
    }
    // The menu reads its own list of teams, which was empty until now.
    await refreshNuxtData('org-context-orgs')
    await navigateTo(`/orgs/${data.slug}`)
  }

  async function leave() {
    await signOut()
    await navigateTo('/login')
  }
</script>

<template>
  <ClientOnly>
    <!-- The library's field ids differ between server and browser. -->
    <div class="auth-card">
      <h1 class="auth-card__title">{{ title }}</h1>
      <template v-if="mayCreateTeam">
        <p class="m-0">{{ t('onboarding.team.body') }}</p>
        <form class="flex flex-col gap-4" @submit.prevent="create">
          <GTInput
            v-model="name"
            block
            :label="t('orgs.nameLabel')"
            :help-text="t('onboarding.team.nameHelp')"
            :maxlength="200"
            required
            autofocus
          />
          <GTAlert v-if="error" variant="error" :heading="error" />
          <div>
            <GTButton type="submit" :loading="creating" :disabled="!name.trim()">
              {{ t('onboarding.team.create') }}
            </GTButton>
          </div>
        </form>
      </template>
      <template v-else>
        <p class="m-0">{{ t('onboarding.noTeam.body') }}</p>
        <div>
          <GTButton variant="secondary" @click="leave">{{ t('app.signOut') }}</GTButton>
        </div>
      </template>
    </div>
  </ClientOnly>
</template>
