import { useSyncExternalStore } from 'react'

// Minimal path-based router: enough for a handful of top-level pages,
// with working browser back/forward and shareable addresses.

const subscribe = (onChange: () => void) => {
  window.addEventListener('popstate', onChange)
  return () => window.removeEventListener('popstate', onChange)
}

/** Current pathname, e.g. "/merge-pdfs". Re-renders on navigation. */
export function usePath(): string {
  return useSyncExternalStore(subscribe, () => window.location.pathname)
}

/** onClick for in-app links: a plain click navigates without a reload; Ctrl/middle-click still opens a new tab. */
export const navClick =
  (to: string) =>
  (e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; button: number; preventDefault: () => void }) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    navigate(to)
  }

/** Go to another page without reloading. `replace` swaps the current history entry. */
export function navigate(to: string, replace = false) {
  if (to === window.location.pathname) return
  if (replace) window.history.replaceState(null, '', to)
  else window.history.pushState(null, '', to)
  window.dispatchEvent(new PopStateEvent('popstate'))
}
