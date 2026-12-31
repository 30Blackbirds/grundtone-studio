<script setup lang="ts">
  import { scaleTop, shortDay } from '~~/utils/usage-view'

  // One column for each day. The design system has no chart. The same numbers are in
  // a table on the page; here a day is read with the pointer or the arrow keys.
  const props = defineProps<{
    title: string
    days: { day: string; value: number }[]
    small?: boolean
  }>()

  const { t, locale } = useI18n()
  const at = ref<number | null>(null)
  const top = computed(() => scaleTop(props.days.map((d) => d.value)))
  const compact = computed(
    () => new Intl.NumberFormat(locale.value, { notation: 'compact', maximumFractionDigits: 1 }),
  )
  const last = computed(() => props.days.length - 1)
  const labels = computed(() =>
    [0, Math.floor(last.value / 2), last.value].map((i) =>
      shortDay(props.days[i]!.day, locale.value),
    ),
  )
  const reading = (i: number) =>
    t(
      'usage.reading',
      {
        n: props.days[i]!.value.toLocaleString(locale.value),
        day: shortDay(props.days[i]!.day, locale.value),
      },
      props.days[i]!.value,
    )
  // Another period can have fewer days than the one that was read.
  watch(
    () => props.days.length,
    () => (at.value = null),
  )

  const within = (i: number) => Math.min(last.value, Math.max(0, i))
  function point(event: PointerEvent) {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
    at.value = within(Math.floor(((event.clientX - box.left) / box.width) * props.days.length))
  }
  // A finger that is lifted leaves too, and the day it chose must stay. So must the day of
  // somebody who is reading with the keys.
  function leave(event: PointerEvent) {
    if (event.pointerType === 'touch' || document.activeElement === event.currentTarget) return
    at.value = null
  }
  function press(event: KeyboardEvent) {
    // Alt and an arrow is the way back in the browser.
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const now = at.value ?? last.value
    const to = {
      ArrowLeft: now - 1,
      ArrowDown: now - 1,
      ArrowRight: now + 1,
      ArrowUp: now + 1,
      Home: 0,
      End: last.value,
    }[event.key]
    if (to === undefined) return
    event.preventDefault()
    at.value = within(to)
  }
</script>

<template>
  <figure class="day-chart" :class="{ 'day-chart--small': small }">
    <figcaption class="day-chart__head">
      <h2 class="m-0">{{ title }}</h2>
      <p class="m-0 text-secondary" aria-hidden="true">
        {{ at === null ? t('usage.eachDay') : reading(at) }}
      </p>
    </figcaption>
    <div class="day-chart__scale" aria-hidden="true">
      <span v-for="part in [1, 0.5, 0]" :key="part">{{ compact.format(top * part) }}</span>
    </div>
    <!-- A slider for a screen reader: one value at a time, moved with the arrow keys. -->
    <div
      class="day-chart__plot"
      :class="{ 'day-chart__plot--dense': days.length > 40 }"
      tabindex="0"
      role="slider"
      :aria-label="t('usage.readDays', { title })"
      aria-valuemin="1"
      :aria-valuemax="days.length"
      :aria-valuenow="(at ?? last) + 1"
      :aria-valuetext="reading(at ?? last)"
      @pointermove="point"
      @pointerdown="point"
      @pointerleave="leave"
      @focus="at ??= last"
      @blur="at = null"
      @keydown="press"
    >
      <!-- The height is DATA, so it is bound. -->
      <span
        v-for="(d, i) in days"
        :key="d.day"
        class="day-chart__day"
        :class="{ 'day-chart__day--on': at === i }"
        :style="{ '--share': d.value / top }"
      />
    </div>
    <div class="day-chart__dates" aria-hidden="true">
      <span v-for="(label, i) in labels" :key="i">{{ label }}</span>
    </div>
  </figure>
</template>
