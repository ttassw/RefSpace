import type { CodexBridgeInputImage } from './codexBridgeClient'
import type { CollectedUpstreamContext } from './collectUpstreamContext'
import type { StoredImageAssetRecord } from './imageAssetStorage'

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function getStringField(data: Record<string, unknown>, key: string) {
  const value = data[key]
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

export function collectCodexImageInputs(params: {
  upstreamContext: CollectedUpstreamContext
  imageAssetMap: Record<string, StoredImageAssetRecord>
}): CodexBridgeInputImage[] {
  const inputs: CodexBridgeInputImage[] = []

  params.upstreamContext.items.forEach((item) => {
    if (item.kind !== 'image') {
      return
    }

    const data = isRecord(item.raw) ? item.raw : {}
    const assetId = getStringField(data, 'assetId')
    const imageSrc = getStringField(data, 'imageSrc')
    const asset = assetId ? params.imageAssetMap[assetId] : undefined
    const dataUrl = asset?.variants.full ?? imageSrc

    if (!dataUrl) {
      return
    }

    inputs.push({
      nodeId: item.nodeId,
      title: item.title,
      dataUrl,
      mimeType: asset?.mimeType,
    })
  })

  return inputs
}

export function collectCodexImageInputAssetIds(upstreamContext: CollectedUpstreamContext): string[] {
  return Array.from(new Set(
    upstreamContext.items
      .filter((item) => item.kind === 'image')
      .map((item) => {
        const data = isRecord(item.raw) ? item.raw : {}
        return getStringField(data, 'assetId')
      })
      .filter((assetId): assetId is string => !!assetId),
  ))
}
