import type { ExecutionCacheEntry, WorkflowNode } from './types'
import { hashValue } from './utils'

export type ExecutionCache = {
  get: (key: string) => ExecutionCacheEntry | null
  set: (entry: ExecutionCacheEntry) => void
  delete: (key: string) => void
  clear: () => void
  entries: () => ExecutionCacheEntry[]
}

export function buildNodeCacheKey(options: {
  node: WorkflowNode
  resolvedInputs: Record<string, unknown>
  providerId?: string
  model?: string
  version?: string
}) {
  return hashValue({
    nodeId: options.node.id,
    nodeKind: options.node.kind,
    nodeConfig: options.node.config,
    resolvedInputs: options.resolvedInputs,
    providerId: options.providerId ?? null,
    model: options.model ?? null,
    version: options.version ?? 'runtime-v1',
  })
}

export function createExecutionCache(): ExecutionCache {
  const entriesByKey = new Map<string, ExecutionCacheEntry>()

  return {
    get(key) {
      return entriesByKey.get(key) ?? null
    },
    set(entry) {
      entriesByKey.set(entry.key, entry)
    },
    delete(key) {
      entriesByKey.delete(key)
    },
    clear() {
      entriesByKey.clear()
    },
    entries() {
      return Array.from(entriesByKey.values())
    },
  }
}
