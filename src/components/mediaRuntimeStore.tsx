/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type { StoredImageAssetRecord } from '../lib/imageAssetStorage'
import type { StoredVideoAssetRecord } from '../lib/videoAssetStorage'

type Listener = () => void

export type MediaPerformancePhase = 'interactive' | 'settling' | 'idle'

export type MediaPerformanceSnapshot = {
  phase: MediaPerformancePhase
  viewportZoom: number
}

export type MediaRuntimeStore = {
  getPerformanceSnapshot: () => MediaPerformanceSnapshot
  setPerformanceSnapshot: (nextSnapshot: MediaPerformanceSnapshot, options?: { notify?: boolean }) => void
  subscribePerformance: (listener: Listener) => () => void
  getImageAsset: (assetId?: string) => StoredImageAssetRecord | null
  setImageAssetMap: (nextImageAssetMap: Record<string, StoredImageAssetRecord>) => void
  subscribeImageAsset: (assetId: string, listener: Listener) => () => void
  getVideoAsset: (assetId?: string) => StoredVideoAssetRecord | null
  setVideoAssetMap: (nextVideoAssetMap: Record<string, StoredVideoAssetRecord>) => void
  subscribeVideoAsset: (assetId: string, listener: Listener) => () => void
  getVideoObjectUrl: (assetId?: string) => string | null
  setVideoObjectUrlMap: (nextVideoObjectUrlMap: Record<string, string>) => void
  subscribeVideoObjectUrl: (assetId: string, listener: Listener) => () => void
  reset: () => void
}

const defaultMediaPerformanceSnapshot: MediaPerformanceSnapshot = {
  phase: 'idle',
  viewportZoom: 1,
}

function createListenerSet() {
  return new Set<Listener>()
}

function subscribeWithSet(listenerSet: Set<Listener>, listener: Listener) {
  listenerSet.add(listener)

  return () => {
    listenerSet.delete(listener)
  }
}

function emitListenerSet(listenerSet?: Set<Listener>) {
  listenerSet?.forEach((listener) => listener())
}

function collectChangedKeys<T>(previousMap: Record<string, T>, nextMap: Record<string, T>) {
  const changedKeys = new Set<string>()

  for (const key of Object.keys(previousMap)) {
    if (previousMap[key] !== nextMap[key]) {
      changedKeys.add(key)
    }
  }

  for (const key of Object.keys(nextMap)) {
    if (previousMap[key] !== nextMap[key]) {
      changedKeys.add(key)
    }
  }

  return changedKeys
}

export function createMediaRuntimeStore(): MediaRuntimeStore {
  let performanceSnapshot = defaultMediaPerformanceSnapshot
  let imageAssetMap: Record<string, StoredImageAssetRecord> = {}
  let videoAssetMap: Record<string, StoredVideoAssetRecord> = {}
  let videoObjectUrlMap: Record<string, string> = {}
  const performanceListeners = createListenerSet()
  const imageAssetListenersById = new Map<string, Set<Listener>>()
  const videoAssetListenersById = new Map<string, Set<Listener>>()
  const videoObjectUrlListenersById = new Map<string, Set<Listener>>()

  function subscribeById(
    listenersById: Map<string, Set<Listener>>,
    assetId: string,
    listener: Listener,
  ) {
    const listeners = listenersById.get(assetId) ?? createListenerSet()
    listeners.add(listener)
    listenersById.set(assetId, listeners)

    return () => {
      const currentListeners = listenersById.get(assetId)

      if (!currentListeners) {
        return
      }

      currentListeners.delete(listener)

      if (currentListeners.size === 0) {
        listenersById.delete(assetId)
      }
    }
  }

  function emitByIds(listenersById: Map<string, Set<Listener>>, ids: Iterable<string>) {
    for (const id of ids) {
      emitListenerSet(listenersById.get(id))
    }
  }

  return {
    getPerformanceSnapshot() {
      return performanceSnapshot
    },
    setPerformanceSnapshot(nextSnapshot, options) {
      if (
        performanceSnapshot.phase === nextSnapshot.phase &&
        performanceSnapshot.viewportZoom === nextSnapshot.viewportZoom
      ) {
        return
      }

      performanceSnapshot = nextSnapshot

      if (options?.notify === false) {
        return
      }

      emitListenerSet(performanceListeners)
    },
    subscribePerformance(listener) {
      return subscribeWithSet(performanceListeners, listener)
    },
    getImageAsset(assetId) {
      return assetId ? imageAssetMap[assetId] ?? null : null
    },
    setImageAssetMap(nextImageAssetMap) {
      const changedIds = collectChangedKeys(imageAssetMap, nextImageAssetMap)

      if (changedIds.size === 0) {
        return
      }

      imageAssetMap = nextImageAssetMap
      emitByIds(imageAssetListenersById, changedIds)
    },
    subscribeImageAsset(assetId, listener) {
      return subscribeById(imageAssetListenersById, assetId, listener)
    },
    getVideoAsset(assetId) {
      return assetId ? videoAssetMap[assetId] ?? null : null
    },
    setVideoAssetMap(nextVideoAssetMap) {
      const changedIds = collectChangedKeys(videoAssetMap, nextVideoAssetMap)

      if (changedIds.size === 0) {
        return
      }

      videoAssetMap = nextVideoAssetMap
      emitByIds(videoAssetListenersById, changedIds)
    },
    subscribeVideoAsset(assetId, listener) {
      return subscribeById(videoAssetListenersById, assetId, listener)
    },
    getVideoObjectUrl(assetId) {
      return assetId ? videoObjectUrlMap[assetId] ?? null : null
    },
    setVideoObjectUrlMap(nextVideoObjectUrlMap) {
      const changedIds = collectChangedKeys(videoObjectUrlMap, nextVideoObjectUrlMap)

      if (changedIds.size === 0) {
        return
      }

      videoObjectUrlMap = nextVideoObjectUrlMap
      emitByIds(videoObjectUrlListenersById, changedIds)
    },
    subscribeVideoObjectUrl(assetId, listener) {
      return subscribeById(videoObjectUrlListenersById, assetId, listener)
    },
    reset() {
      imageAssetMap = {}
      videoAssetMap = {}
      videoObjectUrlMap = {}
      performanceSnapshot = defaultMediaPerformanceSnapshot
      emitListenerSet(performanceListeners)
      imageAssetListenersById.forEach((listeners) => emitListenerSet(listeners))
      videoAssetListenersById.forEach((listeners) => emitListenerSet(listeners))
      videoObjectUrlListenersById.forEach((listeners) => emitListenerSet(listeners))
    },
  }
}

const fallbackMediaRuntimeStore = createMediaRuntimeStore()

const MediaRuntimeStoreContext = createContext<MediaRuntimeStore | null>(null)

export function MediaRuntimeStoreProvider({
  children,
  store,
}: {
  children: ReactNode
  store: MediaRuntimeStore
}) {
  return (
    <MediaRuntimeStoreContext.Provider value={store}>
      {children}
    </MediaRuntimeStoreContext.Provider>
  )
}

function useMediaRuntimeStore() {
  return useContext(MediaRuntimeStoreContext) ?? fallbackMediaRuntimeStore
}

export function useMediaPerformanceState() {
  const store = useMediaRuntimeStore()
  const subscribe = useCallback((listener: Listener) => store.subscribePerformance(listener), [store])
  const getSnapshot = useCallback(() => store.getPerformanceSnapshot(), [store])

  return useSyncExternalStore(subscribe, getSnapshot, () => defaultMediaPerformanceSnapshot)
}

function subscribeToPerformance(store: MediaRuntimeStore, enabled: boolean, listener: Listener) {
  return enabled ? store.subscribePerformance(listener) : () => undefined
}

export function useMediaPerformancePhase(enabled = true) {
  const store = useMediaRuntimeStore()
  const subscribe = useCallback(
    (listener: Listener) => subscribeToPerformance(store, enabled, listener),
    [enabled, store],
  )
  const getSnapshot = useCallback(
    () => (enabled ? store.getPerformanceSnapshot().phase : defaultMediaPerformanceSnapshot.phase),
    [enabled, store],
  )

  return useSyncExternalStore(subscribe, getSnapshot, () => defaultMediaPerformanceSnapshot.phase)
}

export function useMediaViewportZoom(enabled = true) {
  const store = useMediaRuntimeStore()
  const subscribe = useCallback(
    (listener: Listener) => subscribeToPerformance(store, enabled, listener),
    [enabled, store],
  )
  const getSnapshot = useCallback(
    () => (enabled ? store.getPerformanceSnapshot().viewportZoom : defaultMediaPerformanceSnapshot.viewportZoom),
    [enabled, store],
  )

  return useSyncExternalStore(subscribe, getSnapshot, () => defaultMediaPerformanceSnapshot.viewportZoom)
}

export function useMediaInteractionActive(enabled = true) {
  const phase = useMediaPerformancePhase(enabled)
  return phase !== 'idle'
}

export function useMediaInteractionIdle(enabled = true) {
  const phase = useMediaPerformancePhase(enabled)
  return phase === 'idle'
}

export function useImageAssetRecord(assetId?: string, enabled = true) {
  const store = useMediaRuntimeStore()
  const subscribe = useCallback(
    (listener: Listener) => (enabled && assetId ? store.subscribeImageAsset(assetId, listener) : () => undefined),
    [assetId, enabled, store],
  )
  const getSnapshot = useCallback(
    () => (enabled ? store.getImageAsset(assetId) : null),
    [assetId, enabled, store],
  )

  return useSyncExternalStore(subscribe, getSnapshot, () => null)
}

export function useVideoAssetRecord(assetId?: string, enabled = true) {
  const store = useMediaRuntimeStore()
  const subscribe = useCallback(
    (listener: Listener) => (enabled && assetId ? store.subscribeVideoAsset(assetId, listener) : () => undefined),
    [assetId, enabled, store],
  )
  const getSnapshot = useCallback(
    () => (enabled ? store.getVideoAsset(assetId) : null),
    [assetId, enabled, store],
  )

  return useSyncExternalStore(subscribe, getSnapshot, () => null)
}

export function useVideoObjectUrl(assetId?: string, enabled = true) {
  const store = useMediaRuntimeStore()
  const subscribe = useCallback(
    (listener: Listener) => (enabled && assetId ? store.subscribeVideoObjectUrl(assetId, listener) : () => undefined),
    [assetId, enabled, store],
  )
  const getSnapshot = useCallback(
    () => (enabled ? store.getVideoObjectUrl(assetId) : null),
    [assetId, enabled, store],
  )

  return useSyncExternalStore(subscribe, getSnapshot, () => null)
}
