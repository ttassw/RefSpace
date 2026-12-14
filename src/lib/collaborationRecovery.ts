import type { CollaborationBackupBundle } from './collaborationBackup'
import type { AudioProductionData } from './audioProductionTypes'
import type { VideoGenerationData } from './jimengGeneration'
import type { DiagramDocument } from './diagramDocument'

type RecoveryOptions = { targetProjectId: string; createId?: () => string; now?: string }

// Match the destination writer's generated paths. Binary records deliberately
// omit relativePath so the destination cannot reuse a source file's identity.
function assetExtension(mimeType: string, fallback: string) {
  const mime = mimeType.toLowerCase()
  for (const [part, extension] of [['jpeg', 'jpg'], ['jpg', 'jpg'], ['png', 'png'], ['webp', 'webp'], ['gif', 'gif'], ['mp4', 'mp4'], ['webm', 'webm'], ['quicktime', 'mov']]) {
    if (mime.includes(part)) return extension
  }
  return fallback
}

/** A detached, additive recovery candidate. No source or destination is mutated. */
export function cloneCollaborationRecovery(bundle: CollaborationBackupBundle, options: RecoveryOptions): CollaborationBackupBundle {
  if (!options.targetProjectId.trim()) throw new Error('恢复副本需要目标项目 ID')
  const copy = structuredClone(bundle)
  const now = options.now ?? new Date().toISOString()
  const createId = options.createId ?? (() => crypto.randomUUID())
  const reserved = new Set([bundle.snapshot.id, options.targetProjectId,
    ...bundle.snapshot.boards.flatMap(board => [board.document.id, board.summary.id]), ...bundle.snapshot.folders.map(folder => folder.id),
    ...bundle.imageAssets.map(asset => asset.id), ...bundle.videoAssets.map(asset => asset.id), ...bundle.binaryAssets.map(asset => asset.id)])
  function freshId(kind: string) {
    for (let attempt = 0; attempt < 32; attempt++) {
      const token = createId()
      if (typeof token !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(token)) throw new Error('恢复副本 ID 无效')
      const id = `recovery-${kind}-${token}`
      if (!reserved.has(id)) { reserved.add(id); return id }
    }
    throw new Error('无法为恢复副本分配唯一 ID')
  }
  function createMapping(ids: string[], kind: string) {
    const result = new Map<string, string>()
    for (const id of ids) {
      if (result.has(id)) throw new Error(`备份包含重复${kind} ID：${id}`)
      result.set(id, freshId(kind))
    }
    return result
  }
  const boards = createMapping(bundle.snapshot.boards.map(board => board.document.id), 'board')
  const folders = createMapping(bundle.snapshot.folders.map(folder => folder.id), 'folder')
  const images = createMapping(bundle.imageAssets.map(asset => asset.id), 'image')
  const videos = createMapping(bundle.videoAssets.map(asset => asset.id), 'video')
  const binaries = createMapping(bundle.binaryAssets.map(asset => asset.id), 'file')
  const imageRecords = new Map(bundle.imageAssets.map(asset => [asset.id, asset]))
  const videoRecords = new Map(bundle.videoAssets.map(asset => [asset.id, asset]))
  const binaryRecords = new Map(bundle.binaryAssets.map(asset => [asset.id, asset]))
  function mappedAsset(mapping: Map<string, string>, id: string) {
    const next = mapping.get(id)
    if (!next) throw new Error(`备份缺少素材，无法恢复副本：${id}`)
    return next
  }
  function binaryPath(id: string) {
    const asset = binaryRecords.get(id)
    const next = mappedAsset(binaries, id)
    return `assets/files/${next}.${assetExtension(asset!.mimeType, asset!.kind === 'audio' ? 'bin' : 'dat')}`
  }

  copy.snapshot.id = options.targetProjectId
  copy.snapshot.title = `${bundle.snapshot.title}（恢复副本）`
  copy.snapshot.updatedAt = now
  copy.snapshot.lastFlowId = bundle.snapshot.lastFlowId ? boards.get(bundle.snapshot.lastFlowId) : undefined
  for (const folder of copy.snapshot.folders) {
    folder.id = folders.get(folder.id)!
    folder.name = `恢复副本 · ${folder.name}`
  }
  for (const board of copy.snapshot.boards) {
    const id = boards.get(board.document.id)!
    board.document.id = id
    board.document.title += '（恢复副本）'
    board.document.updatedAt = now
    board.document.revision = 0
    board.summary.id = id
    board.summary.title = board.document.title
    board.summary.updatedAt = now
    if (board.summary.folderId) {
      const folderId = folders.get(board.summary.folderId)
      if (!folderId) throw new Error(`备份白板引用了不存在的文件夹：${board.summary.folderId}`)
      board.summary.folderId = folderId
    }
    for (const node of board.document.nodes) {
      const data = node.data as unknown as Record<string, unknown>
      const assetId = typeof data.assetId === 'string' && data.assetId ? data.assetId : undefined
      if (['imageNode', 'videoNode', 'audioNode', 'fileNode', 'attachmentNode'].includes(node.type ?? '') &&
          !assetId && typeof data.relativePath === 'string' && data.relativePath) {
        throw new Error(`备份媒体缺少素材 ID，无法安全恢复相对路径：${node.id}`)
      }
      if (node.type === 'imageNode' && assetId) {
        data.assetId = mappedAsset(images, assetId)
        data.relativePath = `assets/images/${data.assetId}/full.${assetExtension(imageRecords.get(assetId)!.mimeType, 'jpg')}`
        delete data.imageSrc
      } else if (node.type === 'videoNode' && assetId) {
        data.assetId = mappedAsset(videos, assetId)
        const asset = videoRecords.get(assetId)!
        data.relativePath = `assets/videos/${data.assetId}.${assetExtension(asset.mimeType, 'mp4')}`
        data.posterSrc = asset.posterSrc
      } else if (['audioNode', 'fileNode', 'attachmentNode'].includes(node.type ?? '') && assetId) {
        data.assetId = mappedAsset(binaries, assetId)
        data.relativePath = binaryPath(assetId)
        data[node.type === 'audioNode' ? 'audioSrc' : 'fileSrc'] = binaryRecords.get(assetId)!.dataUrl
      } else if (node.type === 'diagramNode' && data.document) {
        const document = data.document as DiagramDocument
        data.document = { ...document, blocks: document.blocks.map(block =>
          block.type === 'image' ? { ...block, assetId: mappedAsset(images, block.assetId) } : block) }
      } else if (node.type === 'videoGeneration') {
        const generation = node.data as VideoGenerationData
        for (const part of generation.parts) if (part.type === 'image') part.assetId = mappedAsset(images, part.assetId)
        generation.jobs = []
      } else if (node.type === 'audioProduction') {
        const production = node.data as AudioProductionData
        for (const candidate of production.candidates) {
          const previousId = candidate.assetId
          candidate.assetId = mappedAsset(binaries, previousId)
          candidate.relativePath = binaryPath(previousId)
        }
        delete production.job
      } else if (node.type === 'codexNode' && data.status === 'running') {
        data.status = 'idle'; data.error = null
      } else if (node.type === 'boardReference' && typeof data.boardId === 'string') {
        data.boardId = boards.get(data.boardId) ?? data.boardId
      }
    }
  }
  for (const asset of copy.imageAssets) asset.id = images.get(asset.id)!
  for (const asset of copy.videoAssets) asset.id = videos.get(asset.id)!
  for (const asset of copy.binaryAssets) { asset.id = binaries.get(asset.id)!; delete asset.relativePath }
  return copy
}
