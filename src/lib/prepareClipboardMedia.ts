import type { Node } from 'reactflow'
import { collectDiagramImageAssetIds } from './diagramDocument'
import type { StoredImageAssetRecord } from './imageAssetStorage'
import type { StoredVideoAssetRecord } from './videoAssetStorage'

export type ClipboardMediaPreparationOptions = {
  ensureImageAssets: (ids: readonly string[]) => Promise<readonly StoredImageAssetRecord[]>
  ensureVideoAssets: (ids: readonly string[]) => Promise<readonly StoredVideoAssetRecord[]>
  assertCurrent: () => void
}

/** Prepare complete payload references, regardless of visibility or collapsed membership. */
export async function prepareClipboardMedia<TData>(
  nodes: readonly Node<TData>[],
  { ensureImageAssets, ensureVideoAssets, assertCurrent }: ClipboardMediaPreparationOptions,
): Promise<void> {
  assertCurrent()
  const imageIds = collectDiagramImageAssetIds([...nodes]).filter(id => typeof id === 'string' && id.trim().length > 0)
  const videoIds = [...new Set(nodes.flatMap(node => {
    const assetId = (node.data as { assetId?: unknown } | null)?.assetId
    return node.type === 'videoNode' && typeof assetId === 'string' && assetId.trim().length > 0 ? [assetId] : []
  }))]
  if (!imageIds.length && !videoIds.length) return

  async function ensureCurrent<T extends { id: string }>(
    ids: readonly string[], ensure: (ids: readonly string[]) => Promise<readonly T[]>,
  ): Promise<readonly T[]> {
    if (!ids.length) return []
    const records = await ensure(ids)
    assertCurrent()
    return records
  }

  const [images, videos] = await Promise.all([
    ensureCurrent(imageIds, ensureImageAssets),
    ensureCurrent(videoIds, ensureVideoAssets),
  ])
  assertCurrent()
  const imageRecordIds = new Set(images.map(record => record.id))
  const videoRecordIds = new Set(videos.map(record => record.id))
  const missingImages = imageIds.filter(id => !imageRecordIds.has(id))
  const missingVideos = videoIds.filter(id => !videoRecordIds.has(id))
  const missing = [
    ...(missingImages.length ? [`图片 ${missingImages.join('、')}`] : []),
    ...(missingVideos.length ? [`视频 ${missingVideos.join('、')}`] : []),
  ]
  if (missing.length) throw new Error(`素材读取不完整：${missing.join('；')}`)
}
