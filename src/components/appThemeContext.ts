import { createContext } from 'react'
import type { AppTheme } from '../lib/appTheme'

export type AppThemeContextValue = {
  theme: AppTheme
  toggleTheme: () => void
}

export const AppThemeContext = createContext<AppThemeContextValue | null>(null)
