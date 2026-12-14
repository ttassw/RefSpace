import type { StoredFlowProjectSnapshot } from './flowStorage'
import type { StoredImageAssetRecord } from './imageAssetStorage'
import { getImageAssets } from './imageAssetStorage'
import { exportVideoAssetBundle } from './videoAssetStorage'
import { collectProjectAudioAssetIds, getAudioAssets } from './audioAssetStorage'
import { collectDiagramImageAssetIds } from './diagramDocument'
import { loadProjectAssetsById, readProjectBinaryAssetsFromDirectory, type PortableProjectBinaryAssetRecord } from './projectDirectoryStorage'
import { loadHostProjectAssetsById } from './hostProjectStorage'
import type { DesktopHost, ProjectRootToken } from '../platform'
import { assertCompleteCollaborationBackupBundle, type CollaborationBackupBundle } from './collaborationBackup'

export type CollaborationMediaSource = {
  directoryHandle?: FileSystemDirectoryHandle | null
  host?: DesktopHost
  projectRoot?: ProjectRootToken | null
  images?: Record<string, StoredImageAssetRecord>
  stagedImageIds?: ReadonlySet<string>
  stagedVideoIds?: ReadonlySet<string>
  binaryAssets?: PortableProjectBinaryAssetRecord[]
  assertCurrent: () => void
}

const readers = { getImageAssets, exportVideoAssetBundle, getAudioAssets, loadProjectAssetsById,
  readProjectBinaryAssetsFromDirectory, loadHostProjectAssetsById }

/** Collect into detached records. Reading old recovery points must never overwrite live asset IDs. */
export async function collectCollaborationMedia(
  input: StoredFlowProjectSnapshot,
  source: CollaborationMediaSource,
  dependencies = readers,
): Promise<CollaborationBackupBundle> {
  const snapshot = structuredClone(input)
  const nodes = snapshot.boards.flatMap(board => board.document.nodes)
  const imageIds = [...new Set([...collectDiagramImageAssetIds(nodes), ...nodes.flatMap(node => {
    if (node.type !== 'videoGeneration' || !('jobs' in node.data) || !Array.isArray(node.data.jobs)) return []
    return node.data.jobs.flatMap(job => job.inputSnapshot?.parts.flatMap(part => part.type === 'image' ? [part.assetId] : []) ?? [])
  })])]
  const videoIds = [...new Set(nodes.flatMap(node => node.type === 'videoNode' && 'assetId' in node.data && node.data.assetId ? [node.data.assetId] : []))]
  const binaryIds = [...new Set([...collectProjectAudioAssetIds(snapshot), ...nodes.flatMap(node =>
    ['fileNode', 'attachmentNode'].includes(node.type ?? '') && 'assetId' in node.data && node.data.assetId ? [node.data.assetId] : [])])]
  const images = new Map<string, StoredImageAssetRecord>()
  const videos = new Map<string, CollaborationBackupBundle['videoAssets'][number]>()
  const binaries = new Map<string, PortableProjectBinaryAssetRecord>()
  const hasDirectorySource = !!source.directoryHandle || !!(source.host?.runtime === 'tauri' && source.projectRoot)
  source.assertCurrent()
  try {
    if (source.host?.runtime === 'tauri' && source.projectRoot) {
      const assets = await dependencies.loadHostProjectAssetsById({ host: source.host, projectRoot: source.projectRoot,
        imageAssetIds: imageIds, videoAssetIds: videoIds })
      source.assertCurrent()
      assets.imageAssets.forEach(asset => images.set(asset.id, asset))
      assets.videoAssets.forEach(asset => videos.set(asset.id, asset))
      assets.binaryAssets?.forEach(asset => binaries.set(asset.id, asset))
    } else if (source.directoryHandle) {
      const assets = await dependencies.loadProjectAssetsById(source.directoryHandle, { imageAssetIds: imageIds, videoAssetIds: videoIds })
      source.assertCurrent()
      assets.imageAssets.forEach(asset => images.set(asset.id, asset))
      assets.videoAssets.forEach(asset => videos.set(asset.id, asset))
      if (binaryIds.length) {
        const binary = await dependencies.readProjectBinaryAssetsFromDirectory(source.directoryHandle)
        source.assertCurrent()
        binary?.forEach(asset => binaries.set(asset.id, asset))
      }
    }
  } catch (error) {
    source.assertCurrent()
    throw new Error(`备份源目录读取失败：${error instanceof Error ? error.message : '未知错误'}`)
  }
  // Newly staged inputs may only exist in the live cache; original directory records stay detached.
  for (const id of imageIds) if (source.images?.[id] && (!hasDirectorySource || source.stagedImageIds?.has(id))) images.set(id, source.images[id])
  for (const asset of source.binaryAssets ?? []) binaries.set(asset.id, asset)
  const cachedImageIds = imageIds.filter(id => (!hasDirectorySource && !images.has(id))
    || (source.stagedImageIds?.has(id) && !source.images?.[id]))
  const cachedVideoIds = videoIds.filter(id => source.stagedVideoIds?.has(id) || (!hasDirectorySource && !videos.has(id)))
  // A declared staged asset must not silently fall back to an older directory copy.
  cachedImageIds.forEach(id => images.delete(id))
  cachedVideoIds.forEach(id => videos.delete(id))
  const missingBinary = binaryIds.filter(id => !binaries.has(id))
  const [cachedImages, cachedVideos, cachedAudio] = await Promise.all([
    cachedImageIds.length ? dependencies.getImageAssets(cachedImageIds) : {} as Record<string, StoredImageAssetRecord>,
    cachedVideoIds.length ? dependencies.exportVideoAssetBundle(cachedVideoIds) : [],
    missingBinary.length && !hasDirectorySource ? dependencies.getAudioAssets(missingBinary) : [],
  ])
  source.assertCurrent()
  for (const id of cachedImageIds) if (cachedImages[id]?.id === id) images.set(id, cachedImages[id])
  cachedVideos.filter(asset => cachedVideoIds.includes(asset.id)).forEach(asset => videos.set(asset.id, asset))
  cachedAudio.filter(asset => missingBinary.includes(asset.id)).forEach(asset => binaries.set(asset.id, asset))
  const missing = [
    ...imageIds.filter(id => !images.has(id)).map(id => `图片 ${id}`),
    ...videoIds.filter(id => !videos.has(id)).map(id => `视频 ${id}`),
    ...binaryIds.filter(id => !binaries.has(id)).map(id => `文件 ${id}`),
  ]
  if (missing.length) throw new Error(`恢复所需素材不完整：${missing.join('、')}`)
  const result = { snapshot,
    imageAssets: imageIds.map(id => { const asset = images.get(id)!; return { ...asset, variants: { ...asset.variants } } }),
    videoAssets: videoIds.map(id => ({ ...videos.get(id)! })),
    binaryAssets: binaryIds.map(id => ({ ...binaries.get(id)! })),
  }
  assertCompleteCollaborationBackupBundle(result)
  return result
}
