import type { ExecutionQueueSnapshot } from './types'

type Listener = () => void

export type ExecutionQueueStore = {
  getSnapshot: () => ExecutionQueueSnapshot
  subscribe: (listener: Listener) => () => void
  queueNode: (nodeId: string) => void
  startNode: (nodeId: string) => void
  finishNode: (nodeId: string) => void
  clear: () => void
}

export function createExecutionQueueStore(maxConcurrency = 2): ExecutionQueueStore {
  let snapshot: ExecutionQueueSnapshot = {
    queuedNodeIds: [],
    runningNodeIds: [],
    maxConcurrency,
  }
  const listeners = new Set<Listener>()

  function emit() {
    listeners.forEach((listener) => listener())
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
    queueNode(nodeId) {
      if (snapshot.queuedNodeIds.includes(nodeId) || snapshot.runningNodeIds.includes(nodeId)) {
        return
      }

      snapshot = {
        ...snapshot,
        queuedNodeIds: [...snapshot.queuedNodeIds, nodeId],
      }
      emit()
    },
    startNode(nodeId) {
      const queuedNodeIds = snapshot.queuedNodeIds.filter((queuedNodeId) => queuedNodeId !== nodeId)
      const runningNodeIds = snapshot.runningNodeIds.includes(nodeId)
        ? snapshot.runningNodeIds
        : [...snapshot.runningNodeIds, nodeId]

      snapshot = {
        ...snapshot,
        queuedNodeIds,
        runningNodeIds,
      }
      emit()
    },
    finishNode(nodeId) {
      if (!snapshot.queuedNodeIds.includes(nodeId) && !snapshot.runningNodeIds.includes(nodeId)) {
        return
      }

      snapshot = {
        ...snapshot,
        queuedNodeIds: snapshot.queuedNodeIds.filter((queuedNodeId) => queuedNodeId !== nodeId),
        runningNodeIds: snapshot.runningNodeIds.filter((runningNodeId) => runningNodeId !== nodeId),
      }
      emit()
    },
    clear() {
      snapshot = {
        ...snapshot,
        queuedNodeIds: [],
        runningNodeIds: [],
      }
      emit()
    },
  }
}
