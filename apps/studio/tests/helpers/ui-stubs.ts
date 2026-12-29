import { defineComponent, h } from 'vue'

// Plain stand-ins for the Grundtone parts of a page: enough to read the text and
// press the buttons. They do not look like the real ones and check no layout.

type Row = Record<string, unknown>

export const GTTable = defineComponent({
  name: 'GTTable',
  props: ['columns', 'rows', 'caption'],
  setup:
    (props, { slots }) =>
    () =>
      h(
        'table',
        { 'aria-label': props.caption },
        (props.rows as Row[]).map((row) =>
          h(
            'tr',
            (props.columns as { key: string }[]).map((c) =>
              h(
                'td',
                { 'data-col': c.key },
                slots[`cell-${c.key}`]?.({ row, value: row[c.key] }) ?? String(row[c.key] ?? ''),
              ),
            ),
          ),
        ),
      ),
})

export const GTButton = defineComponent({
  name: 'GTButton',
  props: ['disabled', 'loading'],
  template: `<button :disabled="disabled"><slot /></button>`,
})

export const GTModal = defineComponent({
  name: 'GTModal',
  props: ['open', 'title'],
  template: `<div v-if="open" role="dialog" :aria-label="title"><slot /></div>`,
})

export const GTConfirmDialog = defineComponent({
  name: 'GTConfirmDialog',
  props: ['open', 'title', 'message', 'confirmLabel', 'cancelLabel', 'confirmDisabled', 'loading'],
  emits: ['confirm', 'update:open'],
  template: `<div v-if="open" role="alertdialog" :aria-label="title">
    {{ title }} {{ message }} <slot />
    <button data-confirm :disabled="confirmDisabled" @click="$emit('confirm')">{{ confirmLabel }}</button>
    <button data-cancel @click="$emit('update:open', false)">{{ cancelLabel }}</button>
  </div>`,
})

const field = (name: string) =>
  defineComponent({
    name,
    props: ['modelValue', 'label', 'options', 'helpText', 'errorText'],
    emits: ['update:modelValue'],
    template: `<label>{{ label }} {{ helpText }} <em>{{ errorText }}</em></label>`,
  })

const text = (name: string, props: string[]) =>
  defineComponent({
    name,
    props,
    setup:
      (p, { slots }) =>
      () =>
        h('div', { 'data-gt': name }, [
          ...props.map((k) => h('p', String((p as Row)[k] ?? ''))),
          slots.default?.(),
        ]),
  })

export const uiStubs = {
  GTTable,
  GTButton,
  GTModal,
  GTConfirmDialog,
  GTInput: field('GTInput'),
  GTTextarea: field('GTTextarea'),
  GTSelect: field('GTSelect'),
  GTRadioGroup: field('GTRadioGroup'),
  GTAlert: text('GTAlert', ['heading']),
  GTEmptyState: text('GTEmptyState', ['title', 'text']),
  GTPageHeader: text('GTPageHeader', ['title', 'description']),
  GTDetails: text('GTDetails', ['summary']),
  GTSummaryList: text('GTSummaryList', []),
  GTSummaryItem: text('GTSummaryItem', ['label']),
  GTAvatar: text('GTAvatar', []),
  GTCopyBox: defineComponent({
    name: 'GTCopyBox',
    props: ['value', 'hint'],
    emits: ['copied'],
    template: `<div data-gt="GTCopyBox">{{ value }} {{ hint }}</div>`,
  }),
  NuxtLink: defineComponent({ props: ['to'], template: `<a :href="to"><slot /></a>` }),
}
