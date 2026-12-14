import { useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import {
  applyAppTheme,
  getSystemAppTheme,
  persistAppTheme,
  readStoredAppTheme,
  type AppTheme,
} from '../lib/appTheme'
import { AppThemeContext, type AppThemeContextValue } from './appThemeContext'

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const [storedTheme, setStoredTheme] = useState<AppTheme | null>(() => readStoredAppTheme())
  const [systemTheme, setSystemTheme] = useState<AppTheme>(() => getSystemAppTheme())
  const theme = storedTheme ?? systemTheme

  useEffect(() => {
    const query = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!query) {
      return
    }

    const handleChange = (event: MediaQueryListEvent) => {
      setSystemTheme(event.matches ? 'dark' : 'light')
    }

    query.addEventListener('change', handleChange)
    return () => query.removeEventListener('change', handleChange)
  }, [])

  useLayoutEffect(() => {
    applyAppTheme(theme)
  }, [theme])

  const value = useMemo<AppThemeContextValue>(() => ({
    theme,
    toggleTheme: () => {
      const nextTheme = theme === 'dark' ? 'light' : 'dark'
      setStoredTheme(nextTheme)
      persistAppTheme(nextTheme)
    },
  }), [theme])

  return <AppThemeContext.Provider value={value}>{children}</AppThemeContext.Provider>
}
