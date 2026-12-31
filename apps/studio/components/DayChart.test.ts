// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import DayChart from './DayChart.vue'

// How it looks is checked in a browser; here what it says.
beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({
    t: (key: string, v?: { n?: string; day?: string }) => (v?.day ? `${v.n} on ${v.day}` : key),
    locale: { value: 'en' },
  }))
})

const chart = (values = [10, 0, 1234]) =>
  mount(DayChart, {
    props: {
      title: 'Calls',
      days: values.map((value, i) => ({ day: `2026-12-0${i + 1}`, value })),
    },
  })
const said = (c: ReturnType<typeof chart>) => c.get('[role=slider]').attributes('aria-valuetext')

describe('the chart of calls for each day', () => {
  it('draws every day against a round top', () => {
    const c = chart()
    const shares = c.findAll('.day-chart__day').map((d) => d.attributes('style'))
    expect(shares).toHaveLength(3)
    expect(shares[1]).toContain('--share: 0')
    expect(c.get('.day-chart__scale').text()).toContain('1.6K')
  })

  it('is read with the arrow keys, and stops at the ends', async () => {
    const c = chart()
    const plot = c.get('[role=slider]')
    await plot.trigger('focus')
    expect(said(c)).toBe('1,234 on Dec 3')
    await plot.trigger('keydown', { key: 'ArrowRight' })
    expect(said(c)).toBe('1,234 on Dec 3')
    await plot.trigger('keydown', { key: 'ArrowLeft' })
    expect(said(c)).toBe('0 on Dec 2')
    expect(c.get('figcaption').text()).toContain('0 on Dec 2')
    await plot.trigger('keydown', { key: 'Home' })
    expect(said(c)).toBe('10 on Dec 1')
    await plot.trigger('blur')
    expect(c.get('figcaption').text()).toContain('usage.eachDay')
  })

  it('leaves Alt and an arrow to the browser', async () => {
    const c = chart()
    const plot = c.get('[role=slider]')
    await plot.trigger('focus')
    await plot.trigger('keydown', { key: 'ArrowLeft', altKey: true })
    expect(said(c)).toBe('1,234 on Dec 3')
    await plot.trigger('keydown', { key: 'ArrowDown' })
    expect(said(c)).toBe('0 on Dec 2')
  })

  it('🔴 keeps the day a finger chose, and forgets the one a mouse leaves', async () => {
    const c = chart()
    const plot = c.get('[role=slider]')
    plot.element.getBoundingClientRect = () => ({ left: 0, width: 300 }) as DOMRect
    await plot.trigger('pointerdown', { clientX: 10, pointerType: 'touch' })
    await plot.trigger('pointerleave', { pointerType: 'touch' })
    await plot.trigger('focus')
    expect(c.get('figcaption').text()).toContain('10 on Dec 1')
    await plot.trigger('blur')
    await plot.trigger('pointermove', { clientX: 150, pointerType: 'mouse' })
    expect(c.get('figcaption').text()).toContain('0 on Dec 2')
    await plot.trigger('pointerleave', { pointerType: 'mouse' })
    expect(c.get('figcaption').text()).toContain('usage.eachDay')
  })

  it('🔴 forgets the day it was on when the period gets shorter', async () => {
    const c = chart()
    await c.get('[role=slider]').trigger('focus')
    await c.setProps({ days: [{ day: '2026-12-09', value: 7 }] })
    expect(said(c)).toBe('7 on Dec 9')
  })
})
