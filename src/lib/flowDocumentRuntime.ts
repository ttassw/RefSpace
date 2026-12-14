import type { StoredFlowDocument } from './flowStorage'

export type ProjectRuntimeMode = 'legacy' | 'directory'

export interface BoardRuntimeState {
  doc: StoredFlowDocument
  dirty: boolean
  lastSavedAt?: number
}

export interface DirectoryRuntimeState {
  boardRuntimeById: Record<string, BoardRuntimeState>
  boardPathById: Record<string, string>
  // Session-only: retain a successfully opened directory across editor remounts.
  // Browser handles are not project data and must never be written to the manifest.
  directoryBinding?: {
    projectId: string
    handle: FileSystemDirectoryHandle
    manifestHandle: FileSystemFileHandle
    updatedAt: string
  }
}

export function getActiveDirectoryBinding(state: DirectoryRuntimeState | null, projectId: string) {
  return state?.directoryBinding?.projectId === projectId ? state.directoryBinding : undefined
}

export interface FlowDocumentRuntime {
  mode: ProjectRuntimeMode
  directoryState?: DirectoryRuntimeState
  readLegacy: (id: string) => StoredFlowDocument | null
  writeLegacy: (id: string, doc: StoredFlowDocument) => void
}

let runtime: FlowDocumentRuntime | null = null

export function initFlowDocumentRuntime(nextRuntime: FlowDocumentRuntime) {
  runtime = nextRuntime
}

export function getFlowDocument(flowId: string): StoredFlowDocument | null {
  if (!runtime) {
    throw new Error('flowDocumentRuntime not initialized')
  }

  if (runtime.mode === 'directory') {
    const state = runtime.directoryState?.boardRuntimeById[flowId]
    return state?.doc ?? null
  }

  return runtime.readLegacy(flowId)
}

export function setFlowDocument(flowId: string, doc: StoredFlowDocument) {
  if (!runtime) {
    throw new Error('flowDocumentRuntime not initialized')
  }

  if (runtime.mode === 'directory') {
    const state = runtime.directoryState?.boardRuntimeById[flowId]

    if (!state) {
      console.warn('[flowRuntime] missing boardRuntime for id:', flowId)
      return
    }

    state.doc = doc
    state.dirty = true
    return
  }

  runtime.writeLegacy(flowId, doc)
}

export function markFlowDocumentSaved(flowId: string) {
  if (!runtime || runtime.mode !== 'directory') {
    return
  }

  const state = runtime.directoryState?.boardRuntimeById[flowId]

  if (!state) {
    return
  }

  state.dirty = false
  state.lastSavedAt = Date.now()
}

export function isFlowDocumentDirty(flowId: string): boolean {
  if (!runtime) {
    return false
  }

  if (runtime.mode === 'directory') {
    return runtime.directoryState?.boardRuntimeById[flowId]?.dirty ?? false
  }

  return false
}
