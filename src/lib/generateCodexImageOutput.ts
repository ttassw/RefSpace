import type { CodexBridgeGeneratedImage } from './codexBridgeClient'
import { bridgeFetch } from './bridgeRuntimeConfig'
import { createImageAssetFromFile } from './imageAssetStorage'

export type CodexGeneratedImageOutput = {
  assetId: string
  naturalWidth: number
  naturalHeight: number
  title: string
}

function collapseTitle(value: string) {
  const collapsed = value.replace(/\s+/g, ' ').trim()

  if (!collapsed) {
    return 'Codex image'
  }

  return collapsed.length > 44 ? `${collapsed.slice(0, 44)}...` : collapsed
}

async function fetchBridgeBlob(url: string, options?: { fallbackMimeType?: string }) {
  const response = await bridgeFetch(url, 'codex', {
    cache: 'no-store',
    credentials: 'omit',
    timeoutMs: 30000,
  })

  if (!response.ok) {
    throw new Error('Generated image download failed.')
  }

  const blob = await response.blob()
  return blob.type ? blob : blob.slice(0, blob.size, options?.fallbackMimeType ?? 'image/png')
}

export async function createCodexImageOutputs(params: {
  images: CodexBridgeGeneratedImage[]
  isCurrent?: () => boolean
}): Promise<CodexGeneratedImageOutput[]> {
  const outputs: CodexGeneratedImageOutput[] = []

  for (const image of params.images) {
    if (params.isCurrent && !params.isCurrent()) return []
    const blob = await fetchBridgeBlob(image.url, {
      fallbackMimeType: image.mimeType ?? 'image/png',
    })
    if (params.isCurrent && !params.isCurrent()) return []
    const asset = await createImageAssetFromFile(blob, {
      mimeType: blob.type || image.mimeType || 'image/png',
    })
    if (params.isCurrent && !params.isCurrent()) return []

    outputs.push({
      assetId: asset.id,
      naturalWidth: asset.naturalWidth,
      naturalHeight: asset.naturalHeight,
      title: collapseTitle(image.title ?? image.prompt ?? image.path),
    })
  }

  if (outputs.length === 0) {
    throw new Error('Codex CLI did not return image files.')
  }

  return outputs
}
