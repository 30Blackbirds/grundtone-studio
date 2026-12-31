<script setup lang="ts">
  import type { Tokens } from '~~/server/lib/tokens'
  import {
    brandFileUrl,
    ICON_MIN,
    pictureOf,
    type Picture,
    type PictureFile,
  } from '~~/utils/brand-files'
  import { previewTheme } from '~~/utils/preview-theme'
  import { fieldStyle } from '~~/utils/tones'

  // One of the brand's pictures, shown where people will meet it.
  const props = defineProps<{ projectId: string; brandName: string; kind: Picture }>()
  const tokens = defineModel<Tokens>({ required: true })
  const { t } = useI18n()

  const text = (part: string) => t(`brandAssets.picture.${props.kind}.${part}`)
  const own = computed(() => tokens.value.assets?.[props.kind])
  /** Its own, or what is used without it. */
  const url = computed(() => {
    const shown = pictureOf(tokens.value.assets, props.kind)
    return shown ? brandFileUrl(props.projectId, shown.file) : null
  })
  const colors = computed(
    () => previewTheme(tokens.value, props.kind === 'logoDark' ? 'dark' : 'base').colors,
  )
  const min = computed(() =>
    props.kind === 'favicon' || props.kind === 'appIcon' ? ICON_MIN[props.kind] : null,
  )

  const error = ref<string | null>(null)
  const uploading = ref(false)

  function set(picture: PictureFile | undefined) {
    const { [props.kind]: _old, ...others } = tokens.value.assets ?? {}
    const assets = picture ? { ...others, [props.kind]: picture } : others
    const { assets: _all, ...rest } = tokens.value
    tokens.value = Object.keys(assets).length > 0 ? { ...rest, assets } : rest
  }

  interface Refusal {
    code: string
    width?: number
    height?: number
    min?: number
  }
  function reason(refusal: Refusal | undefined): string {
    if (!refusal) return t('brandAssets.errNotStored')
    const { code, ...size } = refusal
    if (code === 'too_large') return t('brandAssets.errTooLarge')
    if (code === 'not_square') return t('brandAssets.errNotSquare', size)
    if (code === 'too_small') return t('brandAssets.errTooSmall', size)
    return t('brandAssets.errPictureFormat')
  }

  async function upload(file: File | undefined) {
    if (!file) {
      error.value = t('brandAssets.errTooLarge')
      return
    }
    error.value = null
    uploading.value = true
    const route = min.value ? 'icon' : 'logo'
    try {
      set(
        await $fetch<PictureFile>(`/api/projects/${props.projectId}/assets/${route}`, {
          method: 'POST',
          query: { kind: props.kind },
          body: file,
        }),
      )
    } catch (err) {
      error.value = reason((err as { data?: { data?: Refusal } }).data?.data)
    } finally {
      uploading.value = false
    }
  }
</script>

<template>
  <section class="flex flex-col gap-3">
    <div>
      <h2 class="text-lg mt-0 mb-1">{{ text('title') }}</h2>
      <p class="text-secondary text-sm m-0">{{ text('help') }}</p>
    </div>

    <template v-if="url">
      <div v-if="kind === 'favicon'" class="picture picture--tab" aria-hidden="true">
        <span class="picture__tab">
          <img :src="url" alt="" width="16" height="16" />
          <span class="truncate">{{ brandName }}</span>
        </span>
        <img :src="url" alt="" width="32" height="32" />
        <img :src="url" alt="" width="16" height="16" />
      </div>
      <!-- The brand's own colours are DATA, so they are bound, not themed. -->
      <div
        v-else-if="kind === 'appIcon'"
        class="picture picture--home"
        :style="fieldStyle(colors.primary)"
        aria-hidden="true"
      >
        <img :src="url" alt="" width="60" height="60" />
        {{ brandName }}
      </div>
      <div v-else class="picture" :style="{ background: colors.background }">
        <img :src="url" :alt="text('title')" />
      </div>
    </template>

    <div v-if="own">
      <GTButton variant="secondary" size="sm" @click="set(undefined)">
        {{ text('remove') }}
      </GTButton>
    </div>
    <p v-if="uploading" class="m-0" role="status">{{ t('brandAssets.uploading') }}</p>
    <AssetUpload
      v-else
      :label="text(own ? 'replace' : 'choose')"
      accept=".svg,.png,image/svg+xml,image/png"
      :help="min ? t('brandAssets.iconRules', { min }) : t('brandAssets.logoRules')"
      :error="error"
      @files="([file]) => upload(file)"
    />
  </section>
</template>

<style scoped>
  .picture {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 1.5rem;
    box-sizing: border-box;
    min-height: 7rem;
    padding: 1rem;
    overflow: hidden;
    border: 1px solid var(--color-border-medium);
    border-radius: var(--radius-md);
    font-size: var(--font-size-sm);
  }

  .picture img {
    flex: none;
    max-width: 70%;
    max-height: 5rem;
    object-fit: contain;
  }

  .picture--tab {
    justify-content: flex-start;
    padding-bottom: 0;
    background: var(--color-surface-alt);
  }

  .picture__tab {
    display: flex;
    flex: 0 1 15rem;
    align-items: center;
    align-self: flex-end;
    gap: 0.625rem;
    min-width: 0;
    padding: 0.625rem 1rem;
    border-radius: var(--radius-md) var(--radius-md) 0 0;
    background: var(--color-surface);
  }

  .picture--home {
    flex-direction: column;
    gap: 0.5rem;
    background: var(--field);
    color: var(--field-ink);
  }

  .picture--home img {
    border-radius: 14px;
    background: var(--color-surface);
    box-shadow: 0 0 0 2px var(--field-ink);
  }
</style>
