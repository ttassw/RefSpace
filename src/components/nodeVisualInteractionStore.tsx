/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from 'react'

export type NodeVisualImageToolMode = 'draw' | 'erase' | null

export type NodeVisualInteractionState = {
  connectionHint: boolean
  activeTool: NodeVisualImageToolMode
  autoplayEnabled: boolean
  renderMounted: boolean
  runtimeVisible: boolean
}

export type NodeVisualInteractionSnapshot = {
  previewTargetId: string | null
  activeImageTool: {
    nodeId: string
    mode: Exclude<NodeVisualImageToolMode, null>
  } | null
  autoplayVideoNodeIds: Set<string>
  renderMountedNodeIds: Set<string>
  runtimeVisibleNodeIds: Set<string>
}

type Listener = () => void

export type NodeVisualInteractionStore = {
  getNodeState: (nodeId: string) => NodeVisualInteractionState
  setSnapshot: (nextSnapshot: NodeVisualInteractionSnapshot) => void
  reset: () => void
  subscribe: (nodeId: string, listener: Listener) => () => void
}

const emptyNodeVisualInteractionState: NodeVisualInteractionState = {
  connectionHint: false,
  activeTool: null,
  autoplayEnabled: false,
  renderMounted: false,
  runtimeVisible: false,
}

function createEmptyNodeVisualInteractionSnapshot(): NodeVisualInteractionSnapshot {
  return {
    previewTargetId: null,
    activeImageTool: null,
    autoplayVideoNodeIds: new Set<string>(),
    renderMountedNodeIds: new Set<string>(),
    runtimeVisibleNodeIds: new Set<string>(),
  }
}

function cloneNodeVisualInteractionSnapshot(
  snapshot: NodeVisualInteractionSnapshot,
): NodeVisualInteractionSnapshot {
  return {
    previewTargetId: snapshot.previewTargetId,
    activeImageTool: snapshot.activeImageTool
      ? {
          nodeId: snapshot.activeImageTool.nodeId,
          mode: snapshot.activeImageTool.mode,
        }
      : null,
    autoplayVideoNodeIds: new Set(snapshot.autoplayVideoNodeIds),
    renderMountedNodeIds: new Set(snapshot.renderMountedNodeIds),
    runtimeVisibleNodeIds: new Set(snapshot.runtimeVisibleNodeIds),
  }
}

export function createNodeVisualInteractionStore(): NodeVisualInteractionStore {
  let snapshot = createEmptyNodeVisualInteractionSnapshot()
  const listenersByNodeId = new Map<string, Set<Listener>>()
  const nodeStateCache = new Map<string, NodeVisualInteractionState>()

  function emit(nodeId: string) {
    listenersByNodeId.get(nodeId)?.forEach((listener) => listener())
  }

  function buildNodeState(nodeId: string): NodeVisualInteractionState {
    return {
      connectionHint: snapshot.previewTargetId === nodeId,
      activeTool: snapshot.activeImageTool?.nodeId === nodeId ? snapshot.activeImageTool.mode : null,
      autoplayEnabled: snapshot.autoplayVideoNodeIds.has(nodeId),
      renderMounted: snapshot.renderMountedNodeIds.has(nodeId),
      runtimeVisible: snapshot.runtimeVisibleNodeIds.has(nodeId),
    }
  }

  function getCachedNodeState(nodeId: string) {
    const nextNodeState = buildNodeState(nodeId)
    const currentNodeState = nodeStateCache.get(nodeId)

    if (
      currentNodeState &&
      currentNodeState.connectionHint === nextNodeState.connectionHint &&
      currentNodeState.activeTool === nextNodeState.activeTool &&
      currentNodeState.autoplayEnabled === nextNodeState.autoplayEnabled &&
      currentNodeState.renderMounted === nextNodeState.renderMounted &&
      currentNodeState.runtimeVisible === nextNodeState.runtimeVisible
    ) {
      return currentNodeState
    }

    nodeStateCache.set(nodeId, nextNodeState)
    return nextNodeState
  }

  function setSnapshot(nextSnapshot: NodeVisualInteractionSnapshot) {
    const changedNodeIds = new Set<string>()
    const previousPreviewTargetId = snapshot.previewTargetId
    const nextPreviewTargetId = nextSnapshot.previewTargetId

    if (previousPreviewTargetId !== nextPreviewTargetId) {
      if (previousPreviewTargetId) {
        changedNodeIds.add(previousPreviewTargetId)
      }

      if (nextPreviewTargetId) {
        changedNodeIds.add(nextPreviewTargetId)
      }
    }

    const previousActiveImageTool = snapshot.activeImageTool
    const nextActiveImageTool = nextSnapshot.activeImageTool

    if (
      previousActiveImageTool?.nodeId !== nextActiveImageTool?.nodeId ||
      previousActiveImageTool?.mode !== nextActiveImageTool?.mode
    ) {
      if (previousActiveImageTool?.nodeId) {
        changedNodeIds.add(previousActiveImageTool.nodeId)
      }

      if (nextActiveImageTool?.nodeId) {
        changedNodeIds.add(nextActiveImageTool.nodeId)
      }
    }

    const videoNodeIds = new Set([
      ...snapshot.autoplayVideoNodeIds,
      ...nextSnapshot.autoplayVideoNodeIds,
    ])

    for (const nodeId of videoNodeIds) {
      if (snapshot.autoplayVideoNodeIds.has(nodeId) !== nextSnapshot.autoplayVideoNodeIds.has(nodeId)) {
        changedNodeIds.add(nodeId)
      }
    }

    const runtimeVisibleNodeIds = new Set([
      ...snapshot.runtimeVisibleNodeIds,
      ...nextSnapshot.runtimeVisibleNodeIds,
    ])

    const renderMountedNodeIds = new Set([
      ...snapshot.renderMountedNodeIds,
      ...nextSnapshot.renderMountedNodeIds,
    ])

    for (const nodeId of renderMountedNodeIds) {
      if (snapshot.renderMountedNodeIds.has(nodeId) !== nextSnapshot.renderMountedNodeIds.has(nodeId)) {
        changedNodeIds.add(nodeId)
      }
    }

    for (const nodeId of runtimeVisibleNodeIds) {
      if (snapshot.runtimeVisibleNodeIds.has(nodeId) !== nextSnapshot.runtimeVisibleNodeIds.has(nodeId)) {
        changedNodeIds.add(nodeId)
      }
    }

    if (changedNodeIds.size === 0) {
      return
    }

    snapshot = cloneNodeVisualInteractionSnapshot(nextSnapshot)
    changedNodeIds.forEach((nodeId) => {
      nodeStateCache.delete(nodeId)
      emit(nodeId)
    })
  }

  return {
    getNodeState(nodeId) {
      return getCachedNodeState(nodeId)
    },
    setSnapshot,
    reset() {
      setSnapshot(createEmptyNodeVisualInteractionSnapshot())
    },
    subscribe(nodeId, listener) {
      const listeners = listenersByNodeId.get(nodeId) ?? new Set<Listener>()
      listeners.add(listener)
      listenersByNodeId.set(nodeId, listeners)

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
    },
  }
}

const fallbackNodeVisualInteractionStore = createNodeVisualInteractionStore()

const NodeVisualInteractionStoreContext = createContext<NodeVisualInteractionStore | null>(null)

export function NodeVisualInteractionStoreProvider({
  children,
  store,
}: {
  children: ReactNode
  store: NodeVisualInteractionStore
}) {
  return (
    <NodeVisualInteractionStoreContext.Provider value={store}>
      {children}
    </NodeVisualInteractionStoreContext.Provider>
  )
}

export function useNodeVisualState(nodeId: string) {
  const store = useContext(NodeVisualInteractionStoreContext) ?? fallbackNodeVisualInteractionStore
  const subscribe = useCallback((listener: Listener) => store.subscribe(nodeId, listener), [nodeId, store])
  const getSnapshot = useCallback(() => store.getNodeState(nodeId), [nodeId, store])

  return useSyncExternalStore(subscribe, getSnapshot, () => emptyNodeVisualInteractionState)
}
