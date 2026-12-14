export function syncObjectUrlCache<TAsset>(options: {
  cache: Map<string, string>
  assets: Record<string, TAsset>
  referencedAssetIds: Set<string>
  createUrl: (asset: TAsset) => string
  revokeUrl?: (url: string) => void
}) {
  const revokeUrl = options.revokeUrl ?? URL.revokeObjectURL
  const nextObjectUrlMap: Record<string, string> = {}

  for (const [assetId, asset] of Object.entries(options.assets)) {
    if (!options.referencedAssetIds.has(assetId)) {
      continue
    }

    const objectUrl = options.cache.get(assetId) ?? options.createUrl(asset)
    options.cache.set(assetId, objectUrl)
    nextObjectUrlMap[assetId] = objectUrl
  }

  for (const [assetId, objectUrl] of options.cache.entries()) {
    if (options.assets[assetId] && options.referencedAssetIds.has(assetId)) {
      continue
    }

    revokeUrl(objectUrl)
    options.cache.delete(assetId)
  }

  return nextObjectUrlMap
}

export function releaseObjectUrlCache(
  cache: Map<string, string>,
  revokeUrl: (url: string) => void = URL.revokeObjectURL,
) {
  for (const objectUrl of cache.values()) {
    revokeUrl(objectUrl)
  }
  cache.clear()
}
