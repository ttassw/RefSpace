import type {
  RuntimeLogEntry,
  RuntimeNodeState,
  RuntimeRunState,
  RuntimeSnapshot,
  ValidationIssue,
} from './types'
import { createRuntimeId } from './utils'

type Listener = () => void

export type RuntimeStore = {
  getSnapshot: () => RuntimeSnapshot
  subscribe: (listener: Listener) => () => void
  subscribeRunState: (listener: Listener) => () => void
  subscribeNodeState: (nodeId: string, listener: Listener) => () => void
  subscribeNodeRuntime: (nodeId: string, listener: Listener) => () => void
  getRunState: () => RuntimeRunState
  getNodeState: (nodeId: string) => RuntimeNodeState
  getNodeOutput: (nodeId: string) => unknown
  getNodeLogs: (nodeId: string) => RuntimeLogEntry[]
  getNodeDiagnostics: (nodeId: string) => ValidationIssue[]
  setRunState: (runState: RuntimeRunState) => void
  patchNodeState: (nodeId: string, patch: Partial<RuntimeNodeState>) => RuntimeNodeState
  setNodeOutput: (nodeId: string, output: unknown) => void
  clearNodeOutput: (nodeId: string) => void
  appendLog: (entry: Omit<RuntimeLogEntry, 'id' | 'timestamp'>) => RuntimeLogEntry
  setDiagnostics: (issues: ValidationIssue[]) => void
  appendDiagnostics: (issues: ValidationIssue[]) => void
  resetNode: (nodeId: string) => void
  resetAll: () => void
}

const defaultRunState: RuntimeRunState = {
  status: 'idle',
  nodeIds: [],
}

const defaultSnapshot: RuntimeSnapshot = {
  runState: defaultRunState,
  nodeStates: {},
  outputsByNodeId: {},
  logsByNodeId: {},
  diagnostics: [],
}

const emptyRuntimeLogs: RuntimeLogEntry[] = []
const emptyValidationIssues: ValidationIssue[] = []

export function createRuntimeStore(): RuntimeStore {
  let snapshot = defaultSnapshot
  const idleNodeStateCache = new Map<string, RuntimeNodeState>()
  let diagnosticsByNodeId = new Map<string, ValidationIssue[]>()
  const listeners = new Set<Listener>()
  const runStateListeners = new Set<Listener>()
  const nodeStateListenersById = new Map<string, Set<Listener>>()
  const nodeRuntimeListenersById = new Map<string, Set<Listener>>()

  function emit() {
    listeners.forEach((listener) => listener())
  }

  function emitRunState() {
    runStateListeners.forEach((listener) => listener())
  }

  function subscribeByNodeId(listenersByNodeId: Map<string, Set<Listener>>, nodeId: string, listener: Listener) {
    const listenersForNode = listenersByNodeId.get(nodeId) ?? new Set<Listener>()
    listenersForNode.add(listener)
    listenersByNodeId.set(nodeId, listenersForNode)

    return () => {
      const currentListeners = listenersByNodeId.get(nodeId)

      if (!currentListeners) {
        return
      }

      currentListeners.delete(listener)

      if (currentListeners.size === 0) {
        listenersByNodeId.delete(nodeId)
      }
    }
  }

  function emitNodeState(nodeId: string) {
    nodeStateListenersById.get(nodeId)?.forEach((listener) => listener())
  }

  function emitNodeRuntime(nodeId: string) {
    nodeRuntimeListenersById.get(nodeId)?.forEach((listener) => listener())
  }

  function getIdleNodeState(nodeId: string): RuntimeNodeState {
    const cachedState = idleNodeStateCache.get(nodeId)

    if (cachedState) {
      return cachedState
    }

    const nextState: RuntimeNodeState = {
      nodeId,
      status: 'idle',
      attempts: 0,
    }
    idleNodeStateCache.set(nodeId, nextState)
    return nextState
  }

  function rebuildDiagnosticsIndex(issues: ValidationIssue[]) {
    const nextDiagnosticsByNodeId = new Map<string, ValidationIssue[]>()

    issues.forEach((issue) => {
      if (!issue.nodeId) {
        return
      }

      const existingIssues = nextDiagnosticsByNodeId.get(issue.nodeId)

      if (existingIssues) {
        existingIssues.push(issue)
        return
      }

      nextDiagnosticsByNodeId.set(issue.nodeId, [issue])
    })

    diagnosticsByNodeId = nextDiagnosticsByNodeId
  }

  function getExistingNodeState(nodeId: string): RuntimeNodeState {
    return snapshot.nodeStates[nodeId] ?? getIdleNodeState(nodeId)
  }

  return {
    getSnapshot() {
      return snapshot
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    subscribeRunState(listener) {
      runStateListeners.add(listener)
      return () => {
        runStateListeners.delete(listener)
      }
    },
    subscribeNodeState(nodeId, listener) {
      return subscribeByNodeId(nodeStateListenersById, nodeId, listener)
    },
    subscribeNodeRuntime(nodeId, listener) {
      return subscribeByNodeId(nodeRuntimeListenersById, nodeId, listener)
    },
    getRunState() {
      return snapshot.runState
    },
    getNodeState(nodeId) {
      return getExistingNodeState(nodeId)
    },
    getNodeOutput(nodeId) {
      return snapshot.outputsByNodeId[nodeId]
    },
    getNodeLogs(nodeId) {
      return snapshot.logsByNodeId[nodeId] ?? emptyRuntimeLogs
    },
    getNodeDiagnostics(nodeId) {
      return diagnosticsByNodeId.get(nodeId) ?? emptyValidationIssues
    },
    setRunState(runState) {
      snapshot = {
        ...snapshot,
        runState,
      }
      emit()
      emitRunState()
    },
    patchNodeState(nodeId, patch) {
      const currentNodeState = getExistingNodeState(nodeId)
      const nextNodeState: RuntimeNodeState = {
        ...currentNodeState,
        ...patch,
      }

      snapshot = {
        ...snapshot,
        nodeStates: {
          ...snapshot.nodeStates,
          [nodeId]: nextNodeState,
        },
      }
      emit()
      emitNodeState(nodeId)
      emitNodeRuntime(nodeId)
      return nextNodeState
    },
    setNodeOutput(nodeId, output) {
      snapshot = {
        ...snapshot,
        outputsByNodeId: {
          ...snapshot.outputsByNodeId,
          [nodeId]: output,
        },
      }
      emit()
      emitNodeRuntime(nodeId)
    },
    clearNodeOutput(nodeId) {
      if (!(nodeId in snapshot.outputsByNodeId)) {
        return
      }

      const nextOutputs = { ...snapshot.outputsByNodeId }
      delete nextOutputs[nodeId]
      snapshot = {
        ...snapshot,
        outputsByNodeId: nextOutputs,
      }
      emit()
      emitNodeRuntime(nodeId)
    },
    appendLog(entry) {
      const nextEntry: RuntimeLogEntry = {
        ...entry,
        id: createRuntimeId('log'),
        timestamp: Date.now(),
      }
      const currentLogs = snapshot.logsByNodeId[entry.nodeId ?? '__global__'] ?? []

      snapshot = {
        ...snapshot,
        logsByNodeId: {
          ...snapshot.logsByNodeId,
          [entry.nodeId ?? '__global__']: [...currentLogs, nextEntry],
        },
      }
      emit()
      if (entry.nodeId) {
        emitNodeRuntime(entry.nodeId)
      }
      return nextEntry
    },
    setDiagnostics(issues) {
      const affectedNodeIds = new Set(snapshot.diagnostics.map((issue) => issue.nodeId).filter((nodeId): nodeId is string => !!nodeId))
      issues.forEach((issue) => {
        if (issue.nodeId) {
          affectedNodeIds.add(issue.nodeId)
        }
      })
      snapshot = {
        ...snapshot,
        diagnostics: [...issues],
      }
      rebuildDiagnosticsIndex(snapshot.diagnostics)
      emit()
      affectedNodeIds.forEach((nodeId) => emitNodeRuntime(nodeId))
    },
    appendDiagnostics(issues) {
      if (issues.length === 0) {
        return
      }

      snapshot = {
        ...snapshot,
        diagnostics: [...snapshot.diagnostics, ...issues],
      }
      rebuildDiagnosticsIndex(snapshot.diagnostics)
      emit()
      issues.forEach((issue) => {
        if (issue.nodeId) {
          emitNodeRuntime(issue.nodeId)
        }
      })
    },
    resetNode(nodeId) {
      const nextNodeStates = { ...snapshot.nodeStates }
      const nextOutputs = { ...snapshot.outputsByNodeId }
      const nextLogs = { ...snapshot.logsByNodeId }
      delete nextNodeStates[nodeId]
      delete nextOutputs[nodeId]
      delete nextLogs[nodeId]
      snapshot = {
        ...snapshot,
        nodeStates: nextNodeStates,
        outputsByNodeId: nextOutputs,
        logsByNodeId: nextLogs,
      }
      emit()
      emitNodeState(nodeId)
      emitNodeRuntime(nodeId)
    },
    resetAll() {
      snapshot = defaultSnapshot
      rebuildDiagnosticsIndex(snapshot.diagnostics)
      emit()
      emitRunState()
      nodeStateListenersById.forEach((listeners) => {
        listeners.forEach((listener) => listener())
      })
      nodeRuntimeListenersById.forEach((listeners) => {
        listeners.forEach((listener) => listener())
      })
    },
  }
}
