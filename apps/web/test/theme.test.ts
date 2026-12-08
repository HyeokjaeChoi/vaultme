import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { THEME_KEY, THEME_SCRIPT } from '../app/shared/lib/theme'

// A fresh document per test: the script adds document-level listeners, as on a real page load.
let doc: Document
let listeners: Record<string, ((e: Event) => void)[]>
let prefersDark: boolean
const run = () => {
  const mm = () => ({ matches: prefersDark })
  const addEventListener = (type: string, fn: (e: Event) => void) => {
    ;(listeners[type] ??= []).push(fn)
  }
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- the script is a string by design (inline in <head>); test runs that same text
  const script = new Function('document', 'matchMedia', 'addEventListener', THEME_SCRIPT) as (
    d: Document,
    m: typeof mm,
    a: typeof addEventListener,
  ) => void
  script(doc, mm, addEventListener)
}
const button = () => doc.querySelector<HTMLButtonElement>('[data-theme-toggle]')!
const theme = () => doc.documentElement.dataset.theme
const colorScheme = () => doc.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')?.content

beforeEach(() => {
  prefersDark = false
  listeners = {}
  doc = document.implementation.createHTMLDocument('')
  doc.head.innerHTML = `<meta name="color-scheme" content="light dark">`
  doc.body.innerHTML = `<button data-theme-toggle data-label="Theme" data-names='{"auto":"Auto","light":"Light","dark":"Dark"}'></button>`
})
afterEach(() => {
  localStorage.clear()
})

describe('theme script', () => {
  it('applies the stored choice and updates meta color-scheme before paint', () => {
    localStorage.setItem(THEME_KEY, 'dark')
    run()
    expect(theme()).toBe('dark')
    expect(colorScheme()).toBe('dark')
  })

  it('ignores a bad stored value', () => {
    localStorage.setItem(THEME_KEY, 'purple')
    run()
    expect(theme()).toBeUndefined()
    expect(colorScheme()).toBe('light dark')
  })

  it('toggles immediately opposite of OS light (auto -> dark -> auto), updates meta and label', () => {
    prefersDark = false
    run()
    doc.dispatchEvent(new Event('DOMContentLoaded'))
    expect(button().getAttribute('aria-label')).toBe('Theme: Auto')
    button().click()
    expect(theme()).toBe('dark')
    expect(colorScheme()).toBe('dark')
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')
    expect(button().getAttribute('aria-label')).toBe('Theme: Dark')
    button().click()
    expect(theme()).toBeUndefined()
    expect(colorScheme()).toBe('light dark')
    expect(localStorage.getItem(THEME_KEY)).toBeNull()
    expect(button().getAttribute('aria-label')).toBe('Theme: Auto')
  })

  it('toggles immediately opposite of OS dark (auto -> light -> auto)', () => {
    prefersDark = true
    run()
    doc.dispatchEvent(new Event('DOMContentLoaded'))
    button().click()
    expect(theme()).toBe('light')
    expect(colorScheme()).toBe('light')
    expect(localStorage.getItem(THEME_KEY)).toBe('light')
    button().click()
    expect(theme()).toBeUndefined()
    expect(colorScheme()).toBe('light dark')
    expect(localStorage.getItem(THEME_KEY)).toBeNull()
  })

  it('syncs theme across tabs on storage events', () => {
    run()
    doc.dispatchEvent(new Event('DOMContentLoaded'))
    localStorage.setItem(THEME_KEY, 'dark')
    const evt = Object.assign(new Event('storage'), { key: THEME_KEY })
    for (const fn of listeners.storage ?? []) fn(evt)
    expect(theme()).toBe('dark')
    expect(colorScheme()).toBe('dark')
    expect(button().getAttribute('aria-label')).toBe('Theme: Dark')
  })

  it('works when storage is blocked', () => {
    const real = Object.getOwnPropertyDescriptor(window, 'localStorage')!
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('blocked')
      },
    })
    try {
      run()
      button().click()
      expect(theme()).toBe('dark')
      button().click()
      expect(theme()).toBeUndefined()
    } finally {
      Object.defineProperty(window, 'localStorage', real)
    }
  })

  it('ignores clicks elsewhere', () => {
    run()
    doc.body.click()
    expect(theme()).toBeUndefined()
  })
})
