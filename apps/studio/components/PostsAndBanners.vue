<script setup lang="ts">
  import type { Seeds } from '@grundtone-studio/palette'
  import { useBrandFonts } from '~~/composables/useBrandFonts'
  import { MAX_POST_PICTURE_BYTES } from '~~/lib/limits'
  import type { Tokens } from '~~/server/lib/tokens'
  import { brandFileUrl } from '~~/utils/brand-files'
  import {
    drawPost,
    loadPostFonts,
    postFile,
    type PostContent,
    type PostPictures,
  } from '~~/utils/post-draw'
  import { POST_TEMPLATES, type PostTemplate } from '~~/utils/post-layout'
  import { checkPhoto, fetchPicture, readPicture } from '~~/utils/post-picture'
  import { POST_GROUPS, POST_SIZE_IDS, POST_SIZES, type PostSizeId } from '~~/utils/post-sizes'
  import { POST_GROUNDS, postTheme, type PostGround } from '~~/utils/post-theme'
  import { saveFile } from '~~/utils/save-file'
  import { zip } from '~~/utils/zip'
  import PostPicture from './PostPicture.vue'

  // Posts and banners from one text, in the brand's look. They are drawn here in the
  // browser: neither the text nor the picture is sent to Studio, and nothing is kept.
  const props = defineProps<{
    projectId: string
    brandName: string
    /** The start of each file name. */
    slug: string
    tokens: Tokens
    seeds: Seeds | null
    /** The live version the look comes from; null when it is the draft. */
    version: number | null
    hasDraft: boolean
  }>()
  const { t } = useI18n()
  const toast = useToast()

  // Kept while the person looks at other parts of the brand, until the page is closed.
  const post = useState<PostContent>(`post-${props.projectId}`, () => ({
    template: 'plain',
    ground: 'main',
    heading: t('preview.sample.event'),
    line: t('preview.sample.doors'),
    button: t('preview.sample.buy'),
  }))
  const photo = useState<HTMLImageElement | null>(`post-photo-${props.projectId}`, () => null)

  const theme = computed(() => postTheme(props.tokens, props.seeds))
  const grounds = computed(() => POST_GROUNDS.filter((g) => theme.value.grounds[g]))
  const ground = computed(() =>
    grounds.value.includes(post.value.ground) ? post.value.ground : 'main',
  )

  const {
    missing: missingFonts,
    loads,
    settled,
  } = useBrandFonts(
    () => props.projectId,
    () => props.tokens,
  )

  const logos = shallowRef<Pick<PostPictures, 'logo' | 'logoDark'>>({ logo: null, logoDark: null })
  const logoFailed = ref(false)
  let logoRun = 0
  let logosRead = Promise.resolve()
  async function readLogos(files: (string | undefined)[]) {
    const mine = ++logoRun
    const read = await Promise.allSettled(
      files.map((file) => file && fetchPicture(brandFileUrl(props.projectId, file))),
    )
    if (mine !== logoRun) return
    const [logo = null, logoDark = null] = read.map((r) =>
      r.status === 'fulfilled' ? r.value || null : null,
    )
    logos.value = { logo, logoDark }
    logoFailed.value = read.some((r) => r.status === 'rejected')
  }
  watch(
    () => [props.tokens.assets?.logo?.file, props.tokens.assets?.logoDark?.file],
    (files) => {
      logosRead = readLogos(files)
    },
    { immediate: true },
  )

  const wanted = computed(() => ({
    theme: theme.value,
    post: { ...post.value, ground: ground.value },
    pictures: { ...logos.value, photo: photo.value },
  }))
  // What is on the screen. It follows what is written, once the letters are there.
  const shown = shallowRef<typeof wanted.value>()
  watch(
    [wanted, loads],
    ([next], _old, onCleanup) => {
      let stale = false
      const timer = setTimeout(async () => {
        await loadPostFonts(next.theme, next.post)
        // A new object each time: the same words are drawn again when a font is there.
        if (!stale) shown.value = { ...next, post: { ...next.post } }
      }, 60)
      onCleanup(() => {
        stale = true
        clearTimeout(timer)
      })
    },
    { immediate: true },
  )

  const tooLong = ref<PostSizeId[]>([])
  function setFits(id: PostSizeId, fits: boolean) {
    const others = tooLong.value.filter((other) => other !== id)
    if (tooLong.value.includes(id) === fits) tooLong.value = fits ? others : [...others, id]
  }
  const ready = computed(() => POST_SIZE_IDS.filter((id) => !tooLong.value.includes(id)))
  const tooLongNames = computed(() =>
    POST_SIZE_IDS.filter((id) => tooLong.value.includes(id))
      .map((id) => t(`posts.size.${id}`).toLowerCase())
      .join(', '),
  )
  const needsPhoto = computed(() => post.value.template === 'picture' && !photo.value)

  const photoError = ref<string | null>(null)
  const form = useTemplateRef<HTMLFormElement>('form')
  let photoRun = 0
  async function takePhoto(file: File | undefined) {
    const mine = ++photoRun
    photoError.value = null
    const wrong = file ? await checkPhoto(file) : 'too_large'
    const read = wrong || !file ? null : await readPicture(file).catch(() => null)
    // Another one was chosen, or this one removed, while a large one was read.
    if (mine !== photoRun) return
    if (read) photo.value = read
    else if (wrong === 'format') photoError.value = t('posts.photoFormat')
    else photoError.value = t(wrong ? 'posts.photoTooLarge' : 'posts.photoBroken')
  }
  async function removePhoto() {
    photoRun++
    photoError.value = null
    photo.value = null
    // The button is gone, and the focus with it.
    await nextTick()
    form.value?.querySelector<HTMLElement>('input[type="file"]')?.focus()
  }

  const making = ref(false)
  let left = false
  onBeforeUnmount(() => {
    left = true
  })
  /**
   * Draws the files anew from what is written now. The pictures on the screen come a
   * moment later, and change if the person goes on writing.
   */
  async function download(ids: readonly PostSizeId[]) {
    making.value = true
    try {
      const { post: written } = wanted.value
      await Promise.all([settled(), logosRead])
      const { theme: look, pictures } = wanted.value
      await loadPostFonts(look, written)
      const files: { name: string; blob: Blob }[] = []
      for (const id of ids) {
        // The fonts leave with the page.
        if (left) return
        const size = POST_SIZES[id]
        const canvas = document.createElement('canvas')
        if (!drawPost(canvas, size, look, written, pictures)) continue
        const { blob, type } = await postFile(canvas, size.maxBytes)
        files.push({ blob, name: `${props.slug}-${id}-${size.w}x${size.h}.${type}` })
      }
      const [first] = files
      if (!first) return
      if (files.length === 1) saveFile(first.blob, first.name)
      else saveFile(await zip(files), `${props.slug}-posts.zip`)
      toast.success(t('posts.downloaded', { count: files.length }, files.length))
    } catch {
      if (!left) toast.error(t('posts.downloadFailed'))
    } finally {
      making.value = false
    }
  }
</script>

<template>
  <div class="flex flex-col gap-4">
    <GTAlert v-if="version === null" variant="info" :heading="t('posts.fromDraft')">
      {{ t('posts.fromDraftBody') }}
    </GTAlert>
    <p v-else class="m-0 text-secondary">
      {{ t(hasDraft ? 'posts.fromLiveNotDraft' : 'posts.fromLive', { version }) }}
    </p>
    <GTAlert
      v-if="missingFonts.length"
      variant="warning"
      :heading="t('preview.fontMissing', { name: missingFonts.join(', ') })"
    />
    <GTAlert v-if="logoFailed" variant="warning" :heading="t('posts.logoMissing')" />

    <div class="posts">
      <form ref="form" class="posts__form" :aria-label="t('posts.content')" @submit.prevent>
        <GTRadioGroup
          :model-value="post.template"
          :label="t('posts.templateLabel')"
          :options="POST_TEMPLATES.map((v) => ({ value: v, label: t(`posts.template.${v}`) }))"
          @update:model-value="(v) => (post.template = v as PostTemplate)"
        />
        <div v-if="post.template === 'picture'" class="flex flex-col gap-3">
          <AssetUpload
            :label="t(photo ? 'posts.photoReplace' : 'posts.photoChoose')"
            accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
            :help="t('posts.photoRules')"
            :max-size="MAX_POST_PICTURE_BYTES"
            :error="photoError"
            @files="([file]) => takePhoto(file)"
          />
          <div v-if="photo">
            <GTButton variant="secondary" size="sm" type="button" @click="removePhoto">
              {{ t('posts.photoRemove') }}
            </GTButton>
          </div>
        </div>
        <GTRadioGroup
          :model-value="ground"
          :label="t('posts.groundLabel')"
          :options="grounds.map((v) => ({ value: v, label: t(`posts.ground.${v}`) }))"
          @update:model-value="(v) => (post.ground = v as PostGround)"
        />
        <GTTextarea v-model="post.heading" :label="t('posts.heading')" :rows="2" block />
        <GTInput v-model="post.line" :label="t('posts.line')" block />
        <GTInput
          v-model="post.button"
          :label="t('posts.button')"
          :help-text="t('posts.buttonHelp')"
          block
        />
        <!-- One region that stays, so the names are read out when they change. The
             alert has a role of its own, and would say it twice. -->
        <div role="status">
          <GTAlert
            v-if="tooLong.length"
            role="presentation"
            variant="warning"
            :heading="t('posts.tooLong')"
          >
            {{ t('posts.tooLongBody', { names: tooLongNames }) }}
          </GTAlert>
          <p v-if="needsPhoto" class="m-0">{{ t('posts.needsPhoto') }}</p>
        </div>
        <div v-if="ready.length && !needsPhoto">
          <!-- Not the kind that Enter in a field presses. -->
          <GTButton type="button" :loading="making" @click="download(POST_SIZE_IDS)">
            {{ t('posts.downloadAll', { count: ready.length }, ready.length) }}
          </GTButton>
        </div>
      </form>

      <div v-if="shown" class="flex flex-col gap-8">
        <section v-for="group in POST_GROUPS" :key="group" :aria-labelledby="`posts-${group}`">
          <h2 :id="`posts-${group}`" class="text-lg mt-0 mb-3">{{ t(`posts.group.${group}`) }}</h2>
          <ul class="posts__list" :data-group="group">
            <li
              v-for="id in POST_SIZE_IDS.filter((s) => POST_SIZES[s].group === group)"
              :key="id"
              :class="`posts__item posts__item--${id}`"
            >
              <PostPicture
                :size-id="id"
                v-bind="shown"
                :label="
                  t('posts.pictureLabel', {
                    size: t(`posts.size.${id}`),
                    brand: brandName,
                    text: [shown.post.heading, shown.post.line].filter(Boolean).join('. '),
                  })
                "
                @fits="(fits) => setFits(id, fits)"
              />
              <h3 class="text-base m-0">{{ t(`posts.size.${id}`) }}</h3>
              <p class="m-0 text-sm text-secondary">
                {{ POST_SIZES[id].w }} × {{ POST_SIZES[id].h }}. {{ t(`posts.use.${id}`) }}
              </p>
              <p v-if="tooLong.includes(id)" class="m-0 text-sm">{{ t('posts.tooLongHere') }}</p>
              <div v-else-if="!needsPhoto">
                <GTButton
                  variant="secondary"
                  size="sm"
                  :disabled="making"
                  :aria-label="t('posts.downloadOne', { size: t(`posts.size.${id}`) })"
                  @click="download([id])"
                >
                  {{ t('posts.download') }}
                </GTButton>
              </div>
            </li>
          </ul>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
  /* The text beside the pictures, and above them on a small screen. */
  .posts {
    display: grid;
    grid-template-columns: 20rem minmax(0, 1fr);
    align-items: start;
    gap: 3rem;
  }

  .posts__form {
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
    min-width: 0;
  }

  .posts__list {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    align-items: start;
    gap: 2rem 1.5rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .posts__item {
    display: flex;
    grid-column: span 2;
    flex-direction: column;
    gap: 0.375rem;
    min-width: 0;
    margin: 0;
  }

  .posts__item--link,
  .posts__item--cover {
    grid-column: span 3;
  }

  .posts__item--billboard,
  .posts__item--leaderboard {
    grid-column: 1 / -1;
  }

  /* As wide as there is room for, never larger than the file. The line shows where
     a white picture ends. */
  .posts__item canvas {
    align-self: flex-start;
    max-width: 100%;
    height: auto;
    margin-bottom: 0.25rem;
    box-shadow: 0 0 0 1px var(--color-border-medium);
  }

  @media (width <= 1100px) {
    .posts {
      grid-template-columns: minmax(0, 1fr);
      gap: 2rem;
    }
  }

  @media (width <= 640px) {
    .posts__item,
    .posts__item--link,
    .posts__item--cover {
      grid-column: 1 / -1;
    }

    .posts__item--portrait canvas,
    .posts__item--square canvas,
    .posts__item--story canvas {
      max-width: 14rem;
    }
  }
</style>
