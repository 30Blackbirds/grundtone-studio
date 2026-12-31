<script setup lang="ts">
  import { drawPost, type PostContent, type PostPictures } from '~~/utils/post-draw'
  import { POST_SIZES, type PostSizeId } from '~~/utils/post-sizes'
  import type { PostTheme } from '~~/utils/post-theme'

  // One post in one size. The canvas has the size of the file and is only shown smaller.
  const props = defineProps<{
    sizeId: PostSizeId
    theme: PostTheme
    post: PostContent
    pictures: PostPictures
    label: string
  }>()
  const emit = defineEmits<{ fits: [boolean] }>()

  const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
  const size = computed(() => POST_SIZES[props.sizeId])
  function draw() {
    if (!canvas.value) return
    emit('fits', drawPost(canvas.value, size.value, props.theme, props.post, props.pictures))
  }
  onMounted(draw)
  watch(() => [props.theme, props.post, props.pictures], draw)
</script>

<template>
  <canvas ref="canvas" role="img" :aria-label="label" />
</template>
