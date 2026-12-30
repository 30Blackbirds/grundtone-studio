<script setup lang="ts">
  import type { BrandSummary, BrandsPayload } from '~~/server/lib/brands'
  import { serverErrorText } from '~~/lib/server-errors'
  import { fieldStyle } from '~~/utils/tones'

  // Set by a layer that sells higher limits (app.config.ts); unset on self-host.
  const upgradePath = useAppConfig().studio.upgradePath

  definePageMeta({ layout: 'app' })

  const { t, locale } = useI18n()
  const route = useRoute()
  const slug = computed(() => route.params.slug as string)

  // No default: a list that never came must not look like a team without brands.
  const {
    data,
    error: loadError,
    refresh,
  } = await useAsyncData<BrandsPayload | null>(
    () => `brands-${slug.value}`,
    () =>
      $fetch<BrandsPayload>('/api/brands', {
        headers: useRequestHeaders(['cookie']),
        query: { organizationSlug: slug.value },
      }),
    { default: () => null },
  )
  const brands = computed(() => data.value?.brands ?? [])

  const brandPath = (brandSlug: string) => `/orgs/${slug.value}/projects/${brandSlug}/theme`
  const action = (b: BrandSummary) =>
    t(`brands.${b.canEdit ? (b.hasDraft ? 'review' : 'edit') : 'view'}`)
  const warningText = (n: number) => t('brands.warnings', { n }, n)

  const canEditAny = computed(() => brands.value.some((b) => b.canEdit))
  const waiting = computed(() =>
    brands.value
      .filter((b) => b.canEdit)
      .flatMap((b) => [
        ...(b.hasDraft
          ? [{ key: `${b.id}-draft`, b, text: t('brands.draft'), link: t('brands.review') }]
          : []),
        ...(b.warnings
          ? [{ key: `${b.id}-warn`, b, text: warningText(b.warnings), link: t('brands.look') }]
          : []),
      ]),
  )
  const now = new Date()

  // Create-project lives in a modal (UX-audit finding #6).
  const showCreate = ref(false)
  const projName = ref('')
  const projSlug = ref('')
  const creating = ref(false)
  const error = ref<string | null>(null)
  // Quota errors get their own, non-scary rendering: this is a plan limit, not
  // a failure. Becomes the upgrade-CTA entry point when checkout lands.
  const quotaLimit = ref<number | null>(null)

  async function create() {
    creating.value = true
    error.value = null
    quotaLimit.value = null
    try {
      await $fetch('/api/projects', {
        method: 'POST',
        body: { name: projName.value, slug: projSlug.value, organizationSlug: slug.value },
      })
      showCreate.value = false
      projName.value = ''
      projSlug.value = ''
      await refresh()
    } catch (err) {
      const data = (err as { data?: { data?: { code?: string; limit?: number } } }).data?.data
      if (data?.code === 'quota_exceeded') {
        quotaLimit.value = data.limit ?? 0
      } else {
        error.value = serverErrorText(t, err, 'projects.createError')
      }
    } finally {
      creating.value = false
    }
  }

  // Kontrakt §2: eksplicit entitlements-refetch på checkout-success-URL'en, så
  // opgraderingen føles øjeblikkelig (ellers op til 60s TTL).
  const router = useRouter()
  const toast = useToast()
  onMounted(async () => {
    if (route.query.upgrade === 'success') {
      toast.success(t('toasts.upgraded'))
      await $fetch('/api/billing/entitlements-refresh', {
        method: 'POST',
        body: { organizationSlug: slug.value },
      }).catch(() => {})
      await router.replace({ query: { ...route.query, upgrade: undefined } })
    }
  })
</script>

<template>
  <section class="p-6">
    <header class="flex flex-wrap gap-3 justify-between items-center mb-6">
      <h1 class="m-0">{{ t('brands.title') }}</h1>
      <GTButton v-if="data?.canCreate && brands.length" @click="showCreate = true">
        {{ t('projects.new') }}
      </GTButton>
    </header>

    <GTAlert v-if="loadError || !data" variant="error" :heading="t('brands.loadFailed')">
      <GTButton size="sm" variant="secondary" @click="refresh()">{{ t('brands.retry') }}</GTButton>
    </GTAlert>

    <div v-else-if="!brands.length" class="brand-first">
      <template v-if="data.canCreate">
        <h2 class="mt-0">{{ t('brands.firstTitle') }}</h2>
        <p>{{ t('brands.firstBody') }}</p>
        <ol class="mb-6">
          <li v-for="step in ['name', 'design', 'install']" :key="step">
            {{ t(`brands.steps.${step}`) }}
          </li>
        </ol>
        <GTButton @click="showCreate = true">{{ t('brands.firstCta') }}</GTButton>
      </template>
      <p v-else class="m-0">{{ t('brands.firstViewer') }}</p>
    </div>

    <template v-else>
      <ul class="brand-wall list-reset">
        <li v-for="b in brands" :key="b.id">
          <NuxtLink :to="brandPath(b.slug)" class="brand-card">
            <!-- The brand's own colour is DATA, so it is bound, not themed. -->
            <span class="brand-card__front" :style="fieldStyle(b.color)">
              <ToneBars class="brand-card__tones" :color="b.color" on-field />
              <h2 class="brand-card__name">{{ b.name }}</h2>
            </span>
            <span class="brand-card__foot">
              <strong>{{
                b.live
                  ? t('project.active', { version: b.live.version })
                  : t('project.notPublished')
              }}</strong>
              <span v-if="b.hasDraft">{{ t('project.draftWaiting') }}</span>
              <span v-if="b.warnings">{{ warningText(b.warnings) }}</span>
              <span class="brand-card__action">{{ action(b) }}</span>
            </span>
          </NuxtLink>
        </li>
      </ul>

      <div v-if="canEditAny || data.activity.length" class="brand-below">
        <section v-if="canEditAny">
          <h2>{{ t('brands.waiting') }}</h2>
          <ul v-if="waiting.length" class="brand-lines list-reset">
            <li v-for="w in waiting" :key="w.key">
              <span
                ><strong>{{ w.b.name }}</strong
                >: {{ w.text }}</span
              >
              <NuxtLink :to="brandPath(w.b.slug)">
                {{ w.link }}<span class="visually-hidden">, {{ w.b.name }}</span>
              </NuxtLink>
            </li>
          </ul>
          <p v-else>{{ t('brands.waitingNone') }}</p>
        </section>
        <section v-if="data.activity.length">
          <h2>{{ t('brands.latest') }}</h2>
          <ul class="brand-lines list-reset">
            <li v-for="a in data.activity" :key="a.id">
              <span>
                <template v-if="a.targetLabel">
                  <NuxtLink v-if="a.brandSlug" :to="brandPath(a.brandSlug)">{{
                    a.targetLabel
                  }}</NuxtLink>
                  <strong v-else>{{ a.targetLabel }}</strong>:
                </template>
                {{ t(auditActionKey(a.action)) }}
              </span>
              <span class="text-tertiary text-sm">
                <template v-if="a.actorEmail">{{ a.actorEmail }}, </template>
                <time
                  :datetime="a.createdAt"
                  :title="absoluteDate(new Date(a.createdAt), locale)"
                  >{{ relativeTime(new Date(a.createdAt), now, locale) }}</time
                >
              </span>
            </li>
          </ul>
          <NuxtLink :to="`/orgs/${slug}/audit`">{{ t('brands.latestAll') }}</NuxtLink>
        </section>
      </div>
    </template>

    <GTModal
      :open="showCreate"
      :title="t('projects.new')"
      :close-label="t('app.close')"
      @update:open="showCreate = $event"
    >
      <form id="create-project-form" class="flex flex-col gap-4" @submit.prevent="create">
        <GTInput v-model="projName" :label="t('projects.nameLabel')" block required />
        <GTInput
          v-model="projSlug"
          :label="t('projects.slugLabel')"
          block
          required
          pattern="[a-z0-9-]+"
        />
        <GTAlert v-if="error" variant="error" :heading="error" />
        <!-- Kvote-mødet, Flow A (designer billing-upgrade-flow v2): blød
             invitation med "Se planer" + dismiss — aldrig en blokerende fejl. -->
        <GTAlert v-if="quotaLimit !== null" variant="info" :heading="$t('quota.heading')">
          <p class="m-0 mb-2">{{ $t('quota.body') }}</p>
          <p class="m-0 mb-3 text-sm text-tertiary">
            {{ $t('quota.meter', { used: quotaLimit, limit: quotaLimit }) }}
          </p>
          <div class="flex gap-3 items-center">
            <GTButton
              v-if="upgradePath"
              size="sm"
              @click="navigateTo(`${upgradePath}?org=${slug}`)"
            >
              {{ $t('quota.cta') }}
            </GTButton>
            <GTButton variant="unstyled" size="sm" @click="quotaLimit = null">
              {{ $t('quota.later') }}
            </GTButton>
          </div>
        </GTAlert>
      </form>
      <template #footer>
        <div class="flex gap-3 justify-end">
          <GTButton type="button" variant="secondary" @click="showCreate = false">
            {{ t('app.cancel') }}
          </GTButton>
          <GTButton type="submit" form="create-project-form" :loading="creating">
            {{ t('app.create') }}
          </GTButton>
        </div>
      </template>
    </GTModal>
  </section>
</template>
