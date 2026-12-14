import type { AssetRef } from './types'

type Listener = () => void

export type AssetStore = {
  getAsset: (assetId?: string) => AssetRef | null
  setAsset: (asset: AssetRef) => void
  setAssets: (assets: AssetRef[]) => void
  subscribe: (listener: Listener) => () => void
}

export function createAssetStore(initialAssets: AssetRef[] = []): AssetStore {
  const assetsById = new Map(initialAssets.map((asset) => [asset.id, asset]))
  const listeners = new Set<Listener>()

  function emit() {
    listeners.forEach((listener) => listener())
  }

  return {
    getAsset(assetId) {
      return assetId ? assetsById.get(assetId) ?? null : null
    },
    setAsset(asset) {
      assetsById.set(asset.id, asset)
      emit()
    },
    setAssets(assets) {
      assetsById.clear()
      assets.forEach((asset) => assetsById.set(asset.id, asset))
      emit()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
