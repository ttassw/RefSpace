import { describe, expect, it, vi } from 'vitest'
import {
  appThemeStorageKey,
  applyAppTheme,
  getSystemAppTheme,
  persistAppTheme,
  readStoredAppTheme,
  resolveInitialAppTheme,
} from './appTheme'

describe('app theme', () => {
  it('prefers a stored user theme over the system theme', () => {
    const storage = { getItem: vi.fn(() => 'dark') }

    expect(resolveInitialAppTheme(storage, false)).toBe('dark')
    expect(storage.getItem).toHaveBeenCalledWith(appThemeStorageKey)
  })

  it('follows the system theme when no user choice exists', () => {
    const storage = { getItem: vi.fn(() => null) }

    expect(resolveInitialAppTheme(storage, true)).toBe('dark')
    expect(getSystemAppTheme(false)).toBe('light')
  })

  it('ignores invalid or inaccessible stored values', () => {
    expect(readStoredAppTheme({ getItem: () => 'sepia' })).toBeNull()
    expect(readStoredAppTheme({ getItem: () => { throw new Error('blocked') } })).toBeNull()
  })

  it('applies and persists the chosen theme without throwing on storage failure', () => {
    const root = document.createElement('html')
    const setItem = vi.fn()

    applyAppTheme('dark', root)

    expect(root.dataset.theme).toBe('dark')
    expect(root.style.colorScheme).toBe('dark')
    expect(persistAppTheme('dark', { setItem })).toBe(true)
    expect(setItem).toHaveBeenCalledWith(appThemeStorageKey, 'dark')
    expect(persistAppTheme('light', { setItem: () => { throw new Error('blocked') } })).toBe(false)
  })
})
