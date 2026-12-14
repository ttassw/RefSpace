import { useCallback, useMemo, useSyncExternalStore } from 'react'
import type {
  RuntimeLogEntry,
  RuntimeNodeState,
  RuntimeRunState,
  RuntimeSnapshot,
  ValidationIssue,
  WorkflowDocument,
  WorkflowNode,
} from '../runtime'
import { useRuntimeUiContext } from './RuntimeUiContext'

const emptyWorkflowDocument: WorkflowDocument = {
  id: 'empty-runtime-document',
  version: 1,
  nodesById: {},
  edgesById: {},
}

const idleNodeState: RuntimeNodeState = {
  nodeId: '',
  status: 'idle',
  attempts: 0,
}

const idleRunState: RuntimeRunState = {
  status: 'idle',
  nodeIds: [],
}

const emptyRuntimeSnapshot: RuntimeSnapshot = {
  runState: idleRunState,
  nodeStates: {},
  outputsByNodeId: {},
  logsByNodeId: {},
  diagnostics: [],
}

const emptyRuntimeLogs: RuntimeLogEntry[] = []
const emptyValidationIssues: ValidationIssue[] = []

const emptyNodeRuntimeDetails = {
  nodeState: idleNodeState,
  output: undefined,
  logs: emptyRuntimeLogs,
  diagnostics: emptyValidationIssues,
}

export function useWorkflowRuntimeDocument() {
  const context = useRuntimeUiContext()
  const documentStore = context?.documentStore
  const subscribe = useCallback(
    (listener: () => void) => (documentStore ? documentStore.subscribe(listener) : () => undefined),
    [documentStore],
  )
  const getSnapshot = useCallback(
    () => (documentStore ? documentStore.getDocument() : emptyWorkflowDocument),
    [documentStore],
  )

  return useSyncExternalStore(subscribe, getSnapshot, () => emptyWorkflowDocument)
}

export function useRuntimeRunState() {
  const context = useRuntimeUiContext()
  const runtimeStore = context?.runtimeStore
  const subscribe = useCallback(
    (listener: () => void) => (runtimeStore ? runtimeStore.subscribeRunState(listener) : () => undefined),
    [runtimeStore],
  )
  const getSnapshot = useCallback(
    () => (runtimeStore ? runtimeStore.getRunState() : idleRunState),
    [runtimeStore],
  )

  return useSyncExternalStore(subscribe, getSnapshot, () => idleRunState)
}

export function useRuntimeSnapshot() {
  const context = useRuntimeUiContext()
  const runtimeStore = context?.runtimeStore
  const subscribe = useCallback(
    (listener: () => void) => (runtimeStore ? runtimeStore.subscribe(listener) : () => undefined),
    [runtimeStore],
  )
  const getSnapshot = useCallback(
    () => runtimeStore?.getSnapshot() ?? emptyRuntimeSnapshot,
    [runtimeStore],
  )

  return useSyncExternalStore(subscribe, getSnapshot, () => emptyRuntimeSnapshot)
}

export function useNodeRuntimeState(nodeId: string | null) {
  const context = useRuntimeUiContext()
  const runtimeStore = context?.runtimeStore
  const subscribe = useCallback(
    (listener: () => void) => (runtimeStore && nodeId ? runtimeStore.subscribeNodeState(nodeId, listener) : () => undefined),
    [nodeId, runtimeStore],
  )
  const getSnapshot = useCallback(
    () => (runtimeStore && nodeId ? runtimeStore.getNodeState(nodeId) : idleNodeState),
    [nodeId, runtimeStore],
  )

  return useSyncExternalStore(subscribe, getSnapshot, () => idleNodeState)
}

export function useNodeRuntimeDetails(nodeId: string | null) {
  const runtimeSnapshot = useRuntimeSnapshot()
  const nodeState = useNodeRuntimeState(nodeId)

  return useMemo(() => {
    if (!nodeId) {
      return emptyNodeRuntimeDetails
    }

    return {
      nodeState,
      output: runtimeSnapshot.outputsByNodeId[nodeId],
      logs: runtimeSnapshot.logsByNodeId[nodeId] ?? emptyRuntimeLogs,
      diagnostics: runtimeSnapshot.diagnostics.filter((issue) => issue.nodeId === nodeId),
    }
  }, [nodeId, nodeState, runtimeSnapshot])
}

export function useWorkflowNode(nodeId: string | null): WorkflowNode | null {
  const workflowDocument = useWorkflowRuntimeDocument()

  if (!nodeId) {
    return null
  }

  return workflowDocument.nodesById[nodeId] ?? null
}

export function useInteractionSimplified() {
  return useRuntimeUiContext()?.interactionSimplified ?? false
}

export function useRuntimeEngine() {
  return useRuntimeUiContext()?.engine ?? null
}

export function useRuntimeQueueStore() {
  return useRuntimeUiContext()?.queueStore ?? null
}
