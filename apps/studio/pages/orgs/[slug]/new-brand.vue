<script setup lang="ts">
  import { BRAND_NAME_MAX } from '~~/lib/limits'
  import { serverErrorText } from '~~/lib/server-errors'
  import type { BrandsPayload } from '~~/server/lib/brands'
  import { chosenClient, pickOf } from '~~/utils/client-choice'
  import { setSeeds } from '~~/utils/theme-source'
  import { fieldStyle } from '~~/utils/tones'

  // A name and one colour are enough. The brand and its first draft are stored in
  // one step, and nothing is live before somebody publishes.
  definePageMeta({ layout: 'app' })

  const { t } = useI18n()
  const toast = useToast()
  const route = useRoute()
  const slug = route.params.slug as string
  const brandsPath = `/orgs/${slug}`
  useHead({ title: () => `${t('newBrand.title')} · ${t('app.name')}` })

  const {
    data: brands,
    error: loadError,
    refresh,
  } = await useAsyncData<BrandsPayload | null>(
    `brands-${slug}`,
    () =>
      $fetch<BrandsPayload>('/api/brands', {
        headers: useRequestHeaders(['cookie']),
        query: { organizationSlug: slug },
      }),
    { default: () => null },
  )

  const name = ref('')
  const client = ref(pickOf(null))
  // Coming from the list of one client, the brand is for that client. The clients may
  // come late, after a "Try again".
  watch(
    brands,
    (now, before) => {
      if (!before) client.value = pickOf(now?.clients.find((c) => c.id === route.query.client)?.id)
    },
    { immediate: true },
  )
  const clientError = ref('')
  watch(client, () => (clientError.value = ''))
  // A place to start. The person picks their own.
  const theme = ref(setSeeds({ tokens: {}, source: null }, { primary: '#0059b3' }))
  const fieldColor = computed(() => theme.value.tokens.colors?.primary ?? null)

  const creating = ref(false)
  const nameError = ref('')
  const error = ref<string | null>(null)
  const limit = ref<number | null>(null)
  watch(name, () => (nameError.value = ''))

  const form = useTemplateRef<HTMLFormElement>('form')
  async function focusOn(field: string) {
    await nextTick()
    form.value?.querySelector<HTMLInputElement>(`[name=${field}]`)?.focus()
  }
  function refuseName(text: string) {
    nameError.value = text
    return focusOn('brand-name')
  }

  async function create() {
    if (!name.value.trim()) return refuseName(t('newBrand.nameMissing'))
    const chosen = chosenClient(client.value)
    if (chosen === undefined) {
      clientError.value = t('clients.nameMissing')
      return focusOn('client-name')
    }
    creating.value = true
    error.value = null
    limit.value = null
    try {
      const made = await $fetch<{ slug: string }>('/api/projects', {
        method: 'POST',
        body: {
          name: name.value,
          seeds: theme.value.source?.seeds,
          organizationSlug: slug,
          ...(chosen && { client: chosen }),
        },
      })
      toast.success(t('newBrand.saved'))
      await navigateTo(`/orgs/${slug}/projects/${made.slug}/theme`)
    } catch (err) {
      const data = (err as { data?: { data?: { code?: string; limit?: number } } }).data?.data
      if (data?.code === 'quota_exceeded') limit.value = data.limit ?? 0
      else if (data?.code === 'name_taken') await refuseName(t('errors.name_taken'))
      else error.value = serverErrorText(t, err, 'newBrand.failed')
    } finally {
      creating.value = false
    }
  }
</script>

<template>
  <section v-if="!brands?.canCreate" class="p-6">
    <h1 class="mt-0">{{ t('newBrand.title') }}</h1>
    <GTAlert v-if="loadError || !brands" variant="error" :heading="t('brands.loadFailed')">
      <GTButton size="sm" variant="secondary" @click="refresh()">{{ t('brands.retry') }}</GTButton>
    </GTAlert>
    <template v-else>
      <p>{{ t('newBrand.notAllowed') }}</p>
      <PageBackLink :to="brandsPath" :label="t('project.all')" />
    </template>
  </section>

  <div v-else>
    <!-- The brand's own colour is DATA, so it is bound, not themed. -->
    <header class="field" :style="fieldStyle(fieldColor)">
      <ToneBars class="field__tones" :color="fieldColor" on-field />
      <div class="field__in">
        <PageBackLink :to="brandsPath" :label="t('project.all')" />
        <h1 class="field__name">{{ name.trim() || t('newBrand.title') }}</h1>
        <p class="field__state">{{ t('newBrand.intro') }}</p>
      </div>
    </header>

    <section class="p-6">
      <div class="editor-layout">
        <form ref="form" class="flex flex-col gap-6" novalidate @submit.prevent="create">
          <GTInput
            v-model="name"
            name="brand-name"
            :label="t('newBrand.name')"
            :error-text="nameError"
            :maxlength="BRAND_NAME_MAX"
            autocomplete="off"
            required
            block
          />
          <BrandColors v-model="theme" />
          <ClientPicker v-model="client" :clients="brands.clients" :name-error="clientError" />
          <BrandLimit v-if="limit !== null" kind="brands" :limit="limit" :team="slug" />
          <GTAlert v-if="error" variant="error" :heading="error" />
          <div class="flex flex-wrap gap-3">
            <GTButton type="submit" :loading="creating">{{ t('newBrand.create') }}</GTButton>
            <GTButton type="button" variant="secondary" @click="navigateTo(brandsPath)">
              {{ t('app.cancel') }}
            </GTButton>
          </div>
        </form>
        <div class="new-brand__samples">
          <ThemeSample :tokens="theme.tokens" mode="base" :caption="t('newBrand.light')" />
          <ThemeSample :tokens="theme.tokens" mode="dark" :caption="t('newBrand.dark')" />
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
  .new-brand__samples {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr));
    gap: 1.5rem;
    align-content: start;
  }

  /* Beside a long form the picture stays in view while a colour is chosen. */
  @media (width > 1100px) {
    .new-brand__samples {
      position: sticky;
      top: calc(var(--menubar-height) + 1rem);
      align-self: start;
    }
  }
</style>
