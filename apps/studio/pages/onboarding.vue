<script setup lang="ts">
  import { signOut } from '~~/lib/auth-client'

  definePageMeta({ layout: 'auth' })

  const { t } = useI18n()
  const { state, stepIndex } = useOnboardingState()
  const { data: features } = await useFetch<{ createOrganizations?: boolean }>('/api/features', {
    key: 'features',
  })
  // Only a clear "no" closes the way: the server decides either way.
  const mayCreateTeam = computed(() => features.value?.createOrganizations !== false)

  const steps = computed(() =>
    (['org', 'project', 'tokens', 'install'] as const).map((id) => t(`onboarding.steps.${id}`)),
  )
  const stepLabel = computed(() =>
    t('onboarding.stepLabel', {
      current: stepIndex.value + 1,
      total: steps.value.length,
      title: steps.value[stepIndex.value] ?? '',
    }),
  )
  useHead({ title: () => `${stepLabel.value} · ${t('app.name')}` })

  async function leave() {
    await signOut()
    await navigateTo('/login')
  }
</script>

<template>
  <ClientOnly>
    <!-- The wizard's state lives in the browser, and the library's field ids
         differ between server and browser. -->
    <div v-if="!mayCreateTeam" class="auth-card">
      <OnboardingStepHeader
        :title="t('onboarding.noTeam.title')"
        :subtitle="t('onboarding.noTeam.body')"
      />
      <div>
        <GTButton variant="secondary" @click="leave">{{ t('app.signOut') }}</GTButton>
      </div>
    </div>
    <div v-else class="auth-card">
      <div class="onboarding-progress">
        <div class="onboarding-progress__track" aria-hidden="true">
          <span
            v-for="(label, i) in steps"
            :key="label"
            class="onboarding-progress__seg"
            :class="{ 'onboarding-progress__seg--on': i <= stepIndex }"
          />
        </div>
        <!-- Read aloud when the step changes; the bar says the same to the eye. -->
        <p role="status" class="m-0 text-sm">{{ stepLabel }}</p>
      </div>

      <OnboardingOrgStep v-if="state.step === 'org'" />
      <OnboardingProjectStep v-else-if="state.step === 'project'" />
      <OnboardingTokensStep v-else-if="state.step === 'tokens'" />
      <OnboardingInstallStep v-else-if="state.step === 'install'" />

      <!-- Before there is a team there is nowhere else to go. -->
      <p v-if="state.orgSlug && state.step !== 'install'" class="m-0">
        <NuxtLink :to="`/orgs/${state.orgSlug}`">{{ t('onboarding.skip') }}</NuxtLink>
      </p>
    </div>
  </ClientOnly>
</template>
