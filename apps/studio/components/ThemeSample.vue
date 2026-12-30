<script setup lang="ts">
  import { applyThemeToDOM } from '@grundtone/vue'
  import type { Tokens } from '~~/server/lib/tokens'
  import { previewTheme } from '~~/utils/preview-theme'

  // A small picture of a theme, to hold two of them next to each other.
  const props = defineProps<{ tokens: Tokens; mode: 'base' | 'dark'; caption: string }>()
  const { t } = useI18n()
  const root = useTemplateRef<HTMLElement>('root')
  const apply = () =>
    root.value && applyThemeToDOM(previewTheme(props.tokens, props.mode), root.value)
  onMounted(apply)
  watch(() => [props.tokens, props.mode], apply)
</script>

<template>
  <figure class="theme-sample">
    <figcaption class="text-sm">{{ caption }}</figcaption>
    <!-- `inert`: a picture of the theme. Nothing in it can be used. -->
    <div ref="root" class="theme-sample__app" inert>
      <p class="theme-sample__hero">{{ t('preview.sample.event') }}</p>
      <div class="theme-sample__body">
        <p>
          {{ t('preview.sample.doors') }}
          <span class="theme-sample__link">{{ t('preview.sample.link') }}</span>
        </p>
        <p class="theme-sample__second">{{ t('preview.sample.seats') }}</p>
        <div class="flex flex-wrap gap-2">
          <GTButton size="sm">{{ t('preview.sample.buy') }}</GTButton>
          <GTButton size="sm" variant="secondary">{{ t('preview.sample.save') }}</GTButton>
        </div>
      </div>
    </div>
  </figure>
</template>

<style scoped>
  .theme-sample {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    min-width: 0;
    margin: 0;
  }

  .theme-sample figcaption {
    font-weight: 600;
  }

  .theme-sample__app {
    flex: 1;
    overflow: hidden;
    border-radius: var(--radius-md);
    box-shadow: 0 0 0 1px var(--color-border-strong);
    background: var(--color-background);
    color: var(--color-text);
    font-size: var(--font-size-sm);

    --button-raise: 0px;
  }

  .theme-sample__app p {
    margin: 0;
  }

  .theme-sample__app .theme-sample__hero {
    padding: 2rem 1rem 1rem;
    background: var(--color-primary);
    color: var(--color-on-primary);
    font-size: 1.25rem;
    font-weight: 600;
  }

  .theme-sample__body {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 1rem;
  }

  .theme-sample__link {
    color: var(--color-primary);
    text-decoration: underline;
  }

  .theme-sample__second {
    color: var(--color-text-secondary);
  }
</style>
