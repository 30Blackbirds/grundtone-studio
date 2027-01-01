export interface Logo {
  light: string
  dark: string
}

const MARKED = 'img[data-gt-logo]'

/**
 * Gives pictures marked with `data-gt-logo` the brand's logo, also those an app
 * adds later. Only the address is changed: the alternative text is the app's.
 */
export function placeLogo(root: HTMLElement, logo: Logo, isThemed: (el: Element) => boolean) {
  let address = logo.light
  /** What each picture showed before. */
  const before = new WeakMap<Element, string | null>()

  // A part of the page with its own theme has its own logo.
  const isOurs = (img: Element) => {
    let el: Element | null = img
    while (el && el !== root && !isThemed(el)) el = el.parentElement
    return el === root
  }
  const fill = () => {
    for (const img of root.querySelectorAll<HTMLImageElement>(MARKED)) {
      const src = img.getAttribute('src')
      if (!isOurs(img) || src === address) continue
      if (!before.has(img)) before.set(img, src)
      img.src = address
    }
  }
  const added = new MutationObserver(fill)

  return {
    show(mode: keyof Logo) {
      address = logo[mode]
      fill()
    },
    follow: () => added.observe(root, { childList: true, subtree: true }),
    stop: () => added.disconnect(),
    restore() {
      for (const img of root.querySelectorAll(MARKED)) {
        const src = before.get(img)
        if (src) img.setAttribute('src', src)
        else if (before.has(img)) img.removeAttribute('src')
      }
    },
  }
}
