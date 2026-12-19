import { useSyncExternalStore } from 'react'

/**
 * Navigates from code the way a clicked link does, so an unsaved form's dirty
 * guard, which listens for clicks on `<a>`, can still step in. A guard that keeps
 * the click stops it before it reaches this link, or marks it default-prevented.
 */
export function navigateThroughGuard(
  href: string,
  push: (href: string) => void
): void {
  const link = document.createElement('a')
  link.href = href
  link.hidden = true
  link.addEventListener('click', (event) => {
    if (event.defaultPrevented) return
    event.preventDefault()
    push(href)
  })
  document.body.append(link)
  link.click()
  link.remove()
}

/** A media query as state; false on the server and during hydration */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', onChange)
      return () => list.removeEventListener('change', onChange)
    },
    () => window.matchMedia(query).matches,
    () => false
  )
}
