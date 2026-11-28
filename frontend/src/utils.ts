/** "1.4 MB", "320 KB", ... */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let i = 0
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024
    i++
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[i]}`
}

/** How much smaller `after` is than `before`, e.g. "76%" or "99.8%" (never rounds up to 100%). */
export function percentSaved(before: number, after: number): string {
  const pct = (1 - after / before) * 100
  if (pct > 99 || pct < 1) return `${Math.min(pct, 99.9).toFixed(1)}%`
  return `${Math.round(pct)}%`
}

/** File name without its extension. */
export function baseName(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(0, dot) : name
}

/** Lower-case extension without the dot ("" if none). */
export function extOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : ''
}
