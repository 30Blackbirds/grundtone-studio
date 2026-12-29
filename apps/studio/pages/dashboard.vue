<script setup lang="ts">
  import { authClient, organization } from '~~/lib/auth-client'

  // The address people land on after sign-in. It has no content of its own: it
  // goes on to the brands of the team last visited, or to the first steps for a
  // person with no team.
  definePageMeta({ layout: 'app' })

  const { t } = useI18n()
  const failed = ref(false)

  async function goOn() {
    failed.value = false
    const [orgs, session] = await Promise.all([organization.list(), authClient.getSession()])
    // 🔴 No answer is not "no teams". Someone who has a team was once sent to the
    // first steps because an empty starting value was read as the answer.
    if (orgs.error || !orgs.data) {
      failed.value = true
      return
    }
    const last = session.data?.session?.activeOrganizationId
    const org = orgs.data.find((o) => o.id === last) ?? orgs.data[0]
    await navigateTo(org ? `/orgs/${org.slug}` : '/onboarding', { replace: true })
  }

  // In the browser only: the session cookie of a first sign-up is not there yet
  // when the server renders.
  onMounted(goOn)
</script>

<template>
  <section class="p-6">
    <h1 class="visually-hidden">{{ t('app.name') }}</h1>
    <GTAlert v-if="failed" variant="error" :heading="t('start.failed')">
      <GTButton size="sm" variant="secondary" @click="goOn">{{ t('brands.retry') }}</GTButton>
    </GTAlert>
    <div v-else class="flex justify-center p-6"><GTSpinner :label="t('app.loading')" /></div>
  </section>
</template>
