/* eslint-disable react-refresh/only-export-components -- the view store and its provider share one context */
import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react'
import { nextCanvasOverviewMode } from '../lib/canvasDetail'

export type CanvasDetailStore = {
  getSnapshot: () => boolean
  subscribe: (listener: () => void) => () => void
  setZoom: (zoom: number) => boolean
  reset: (zoom: number) => boolean
}

export function createCanvasDetailStore(initialZoom = 1): CanvasDetailStore {
  let overview = nextCanvasOverviewMode(false, initialZoom)
  const listeners = new Set<() => void>()
  function publish(next: boolean) {
    if (next !== overview) {
      overview = next
      for (const listener of [...listeners]) listener()
    }
    return overview
  }
  return {
    getSnapshot: () => overview,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
    setZoom: zoom => publish(nextCanvasOverviewMode(overview, zoom)),
    reset: zoom => publish(nextCanvasOverviewMode(false, zoom)),
  }
}

const CanvasDetailContext = createContext<CanvasDetailStore | null>(null)
const fullDetailSnapshot = () => false
const emptySubscribe = () => () => undefined

export function CanvasDetailStoreProvider({ store, children }: {store: CanvasDetailStore; children: ReactNode}) {
  return <CanvasDetailContext.Provider value={store}>{children}</CanvasDetailContext.Provider>
}

/** Nodes subscribe to one boolean, never the per-frame viewport transform. */
export function useCanvasOverviewMode() {
  const store = useContext(CanvasDetailContext)
  return useSyncExternalStore(store?.subscribe ?? emptySubscribe, store?.getSnapshot ?? fullDetailSnapshot, fullDetailSnapshot)
}
