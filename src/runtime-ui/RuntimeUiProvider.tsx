import type { ReactNode } from 'react'
import { RuntimeUiContext, type RuntimeUiContextValue } from './RuntimeUiContext'

export function RuntimeUiProvider({
  children,
  value,
}: {
  children: ReactNode
  value: RuntimeUiContextValue
}) {
  return (
    <RuntimeUiContext.Provider value={value}>
      {children}
    </RuntimeUiContext.Provider>
  )
}
