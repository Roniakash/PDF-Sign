// Light / dark theme. The dark colours are defined in index.css under
// :root[data-theme='dark']; this file only sets that attribute and remembers the choice.

export type Theme = 'light' | 'dark'

const THEME_KEY = 'oxbow_pdf_theme'

/** The remembered theme; light unless the user chose dark. */
export function currentTheme(): Theme {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light' // storage blocked
  }
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme
  try {
    localStorage.setItem(THEME_KEY, theme)
  } catch {
    /* storage blocked: the choice lasts until the page is reloaded */
  }
}
