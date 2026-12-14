export const appThemeStorageKey = 'flow-whiteboard:app-theme'

export type AppTheme = 'light' | 'dark'

type ThemeStorageReader = Pick<Storage, 'getItem'>
type ThemeStorageWriter = Pick<Storage, 'setItem'>

function isAppTheme(value: unknown): value is AppTheme {
  return value === 'light' || value === 'dark'
}

export function readStoredAppTheme(storage: ThemeStorageReader = window.localStorage): AppTheme | null {
  try {
    const value = storage.getItem(appThemeStorageKey)
    return isAppTheme(value) ? value : null
  } catch {
    return null
  }
}

export function getSystemAppTheme(matchesDarkMode = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false): AppTheme {
  return matchesDarkMode ? 'dark' : 'light'
}

export function resolveInitialAppTheme(
  storage: ThemeStorageReader = window.localStorage,
  matchesDarkMode = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false,
): AppTheme {
  return readStoredAppTheme(storage) ?? getSystemAppTheme(matchesDarkMode)
}

export function persistAppTheme(theme: AppTheme, storage: ThemeStorageWriter = window.localStorage) {
  try {
    storage.setItem(appThemeStorageKey, theme)
    return true
  } catch {
    return false
  }
}

export function applyAppTheme(theme: AppTheme, root: HTMLElement = document.documentElement) {
  root.dataset.theme = theme
  root.style.colorScheme = theme
}
