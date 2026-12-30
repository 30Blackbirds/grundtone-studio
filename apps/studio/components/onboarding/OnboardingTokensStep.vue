<script setup lang="ts">
  import { serverErrorText } from '~~/lib/server-errors'
  import { fieldStyle } from '~~/utils/tones'

  const { t } = useI18n()
  const { state, next, back } = useOnboardingState()

  const submitting = ref(false)
  const error = ref<string | null>(null)

  async function submit() {
    if (!state.value.projectId) {
      error.value = t('onboarding.tokens.noProject')
      return
    }
    submitting.value = true
    error.value = null
    try {
      await $fetch(`/api/projects/${state.value.projectId}/config`, {
        method: 'POST',
        body: { colors: { primary: state.value.primaryColor } },
      })
      next()
    } catch (err) {
      error.value = serverErrorText(t, err, 'onboarding.tokens.error')
    } finally {
      submitting.value = false
    }
  }
</script>

<template>
  <form class="flex flex-col gap-6" @submit.prevent="submit">
    <OnboardingStepHeader
      :title="t('onboarding.tokens.title')"
      :subtitle="t('onboarding.tokens.subtitle')"
    />

    <TokenColorField v-model="state.primaryColor" :label="t('tokens.color.primary')" />

    <!-- The brand as its card will look in the team's list. -->
    <div class="brand-card__front onboarding-brand" :style="fieldStyle(state.primaryColor)">
      <ToneBars class="brand-card__tones" :color="state.primaryColor" on-field />
      <strong class="brand-card__name">{{ state.projectName }}</strong>
    </div>

    <GTAlert v-if="error" variant="error" :heading="error" />

    <div class="flex justify-between gap-3">
      <GTButton type="button" variant="secondary" :disabled="submitting" @click="back">
        {{ t('onboarding.back') }}
      </GTButton>
      <GTButton type="submit" :loading="submitting">
        {{ t('onboarding.continue') }}
      </GTButton>
    </div>
  </form>
</template>
