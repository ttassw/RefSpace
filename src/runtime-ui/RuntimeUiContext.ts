import { createContext, useContext } from 'react'
import type { DocumentStore, ExecutionEngine, ExecutionQueueStore, RuntimeStore } from '../runtime'

export type RuntimeUiContextValue = {
  documentStore: DocumentStore
  runtimeStore: RuntimeStore
  queueStore: ExecutionQueueStore
  engine: ExecutionEngine
  interactionSimplified: boolean
}

export const RuntimeUiContext = createContext<RuntimeUiContextValue | null>(null)

export function useRuntimeUiContext() {
  return useContext(RuntimeUiContext)
}
