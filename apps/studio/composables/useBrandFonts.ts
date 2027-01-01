import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Tokens } from '~~/server/lib/tokens'
import { brandFileUrl } from '~~/utils/brand-files'
import { loadCuratedFont } from '~~/utils/curated-font-css'
import { FONT_SLOTS } from '@grundtone-studio/brand-fonts'
import { previewFamily } from '~~/utils/preview-theme'

/** Loads a brand's fonts into the page while it is shown, under names of their own. */
export function useBrandFonts(projectId: () => string, tokens: () => Tokens) {
  const slots = computed(() => tokens().typography?.slots ?? {})
  const missing = ref<string[]>([])
  /** Counts up each time the fonts have been loaded. */
  const loads = ref(0)

  let faces: FontFace[] = []
  function dropFaces() {
    for (const face of faces) document.fonts.delete(face)
    faces = []
  }
  let run = 0
  async function load() {
    const mine = ++run
    const loaded: FontFace[] = []
    const failed: string[] = []
    for (const role of FONT_SLOTS) {
      const slot = slots.value[role]
      if (!slot) continue
      try {
        if (slot.source === 'curated') {
          await loadCuratedFont(slot.family, slot.weights)
          continue
        }
        for (const [weight, file] of Object.entries(slot.files)) {
          const url = brandFileUrl(projectId(), file)
          loaded.push(await new FontFace(previewFamily(role), `url("${url}")`, { weight }).load())
        }
      } catch {
        failed.push(slot.family)
      }
    }
    if (mine !== run) return
    dropFaces()
    faces = loaded
    for (const face of loaded) document.fonts.add(face)
    missing.value = failed
    loads.value++
  }
  let latest = Promise.resolve()
  const start = () => {
    latest = load()
  }
  watch(() => JSON.stringify(slots.value), start)
  onMounted(start)
  onBeforeUnmount(() => {
    run++
    dropFaces()
  })
  /** Done when the fonts of the latest theme are in the page, or have failed. */
  async function settled() {
    let seen
    do {
      seen = latest
      await seen
    } while (seen !== latest)
  }
  return { missing, loads, settled }
}
