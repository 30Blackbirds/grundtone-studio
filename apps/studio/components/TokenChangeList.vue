<script setup lang="ts">
  import { isColorPath, type TokenChange } from '~~/utils/token-diff'

  // What differs between two versions, with the names the theme editor uses.
  defineProps<{ changes: TokenChange[] }>()
  const { t, te } = useI18n()

  function nameOf(path: string): string {
    const dark = path.startsWith('dark.')
    const [group, slot] = (dark ? path.slice(5) : path).split('.')
    if ((group === 'radius' || group === 'spacing') && te(`tokens.size.${slot}`)) {
      return `${t(`tokens.${group}`)}, ${t(`tokens.size.${slot}`).toLowerCase()}`
    }
    if (group === 'assets') return t(`brandAssets.picture.${slot}.title`)
    const key = group === 'colors' ? `tokens.color.${slot}` : ''
    // Fonts and files have deeper paths with no name of their own.
    if (!key || !te(key)) return path
    return dark ? t('versions.inDark', { name: t(key) }) : t(key)
  }
</script>

<template>
  <ul class="change-list list-reset">
    <li v-for="c in changes" :key="c.path">
      <strong>{{ nameOf(c.path) }}</strong>
      <span class="change-list__values">
        <span>{{ t(`versions.diff.${c.kind}`) }}</span>
        <span v-if="c.from" class="change-list__value">
          <!-- The versions' own stored colours: DATA, so bound and not themed. -->
          <i v-if="isColorPath(c.path)" :style="{ background: c.from }" aria-hidden="true" />
          {{ c.from }}
        </span>
        <span v-if="c.from && c.to" aria-hidden="true">→</span>
        <span v-if="c.from && c.to" class="visually-hidden">{{ t('versions.diffTo') }}</span>
        <span v-if="c.to" class="change-list__value">
          <i v-if="isColorPath(c.path)" :style="{ background: c.to }" aria-hidden="true" />
          {{ c.to }}
        </span>
      </span>
    </li>
  </ul>
</template>

<style scoped>
  .change-list > li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.25rem 1.5rem;
    margin: 0;
    padding: 0.625rem 0;
    border-top: 1px solid var(--color-border-medium);
  }

  .change-list strong,
  .change-list__value {
    overflow-wrap: anywhere;
  }

  .change-list__values,
  .change-list__value {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
    font-size: var(--font-size-sm);
  }

  .change-list i {
    width: 1.5rem;
    height: 1.5rem;
    border: 1px solid var(--color-border-strong);
    border-radius: 4px;
  }
</style>
