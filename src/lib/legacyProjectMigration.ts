import type { Node } from 'reactflow'
import { normalizePersistentEdges, normalizePersistentNodes } from './boardRuntimeSnapshot'
import { WHITEBOARD_BOARD_SCHEMA_VERSION } from './boardFileStorage'
import type {
  StoredFlowDocument,
  StoredFlowProjectSnapshot,
  StoredFlowSummary,
  StoredNodeData,
} from './flowStorage'
import type { StoredImageAssetRecord } from './imageAssetStorage'
import {
  loadProjectFromDirectory,
  type LoadedProjectDirectory,
  type PortableProjectBinaryAssetRecord,
} from './projectDirectoryStorage'
import { isDirectoryHandleEmpty } from './projectDirectoryBinding'
import { WHITEBOARD_PROJECT_SCHEMA_VERSION } from './projectManifestStorage'
import { saveCurrentProject, type SaveProjectResult } from './projectPersistenceService'
import type { PortableVideoAssetRecord } from './videoAssetStorage'

export type LegacyMigrationAssetKind = 'image' | 'video' | 'audio' | 'file'

export type LegacyMigrationMissingAsset = {
  boardId: string
  nodeId: string
  assetField: string
  originalReference: string
  failureReason: string
}

export class LegacyMigrationMissingAssetsError extends Error {
  readonly missingAssets: LegacyMigrationMissingAsset[]

  constructor(missingAssets: LegacyMigrationMissingAsset[]) {
    super(`旧项目迁移缺少 ${missingAssets.length} 个资产`)
    this.name = 'LegacyMigrationMissingAssetsError'
    this.missingAssets = missingAssets
  }
}

export type LegacyMigrationReplacementMap = Record<string, Blob>

export function legacyMigrationMissingAssetKey(issue: Pick<LegacyMigrationMissingAsset, 'boardId' | 'nodeId' | 'assetField'>) {
  return `${issue.boardId}:${issue.nodeId}:${issue.assetField}`
}

type ResolvedSource = {
  blob: Blob
  originalReference: string
  assetField: string
  fileName?: string
}

type MigratedAsset = {
  assetId: string
  relativePath: string
  imageAsset?: StoredImageAssetRecord
  videoAsset?: PortableVideoAssetRecord
  binaryAsset?: PortableProjectBinaryAssetRecord
  missingPlaceholder?: LegacyMigrationMissingAsset
}

export type LegacyProjectMigrationOptions = {
  sourceSnapshot: StoredFlowProjectSnapshot
  targetDirectoryHandle: FileSystemDirectoryHandle
  targetProjectId: string
  targetProjectTitle?: string
  sourceDirectoryHandle?: FileSystemDirectoryHandle | null
  imageAssets?: StoredImageAssetRecord[]
  videoAssets?: PortableVideoAssetRecord[]
  binaryAssets?: PortableProjectBinaryAssetRecord[]
  replacements?: LegacyMigrationReplacementMap
  missingPolicy?: 'fail' | 'placeholder'
  save?: typeof saveCurrentProject
  load?: typeof loadProjectFromDirectory
}

export type LegacyProjectMigrationSuccess = {
  status: 'success'
  project: LoadedProjectDirectory
  migratedSnapshot: StoredFlowProjectSnapshot
  assetCount: number
  placeholderCount: number
}

export type LegacyProjectMigrationFailure = {
  status: 'failed'
  stage: 'target-not-empty' | 'save' | 'verify'
  message: string
  saveResult?: SaveProjectResult
}

export function requiresCurrentProjectMigration(
  projectRuntimeMode: 'legacy' | 'directory',
  documents: Iterable<Pick<StoredFlowDocument, 'schemaVersion'>>,
) {
  return projectRuntimeMode === 'legacy'
    || Array.from(documents).some((document) => document.schemaVersion !== WHITEBOARD_BOARD_SCHEMA_VERSION)
}

const forbiddenSourceFields = [
  'imageSrc',
  'videoSrc',
  'audioSrc',
  'fileSrc',
  'fileUrl',
  'src',
  'url',
  'path',
  'absolutePath',
  'filePath',
  'blob',
  'file',
] as const

function assetKindForNode(node: Node<StoredNodeData>): LegacyMigrationAssetKind | null {
  if (node.type === 'imageNode') return 'image'
  if (node.type === 'videoNode') return 'video'
  if (node.type === 'audioNode') return 'audio'
  if (node.type === 'fileNode' || node.type === 'attachmentNode') return 'file'
  return null
}

function sourceFieldsForKind(kind: LegacyMigrationAssetKind) {
  if (kind === 'image') return ['imageSrc', 'src', 'url', 'relativePath', 'absolutePath', 'filePath', 'blob', 'file']
  if (kind === 'video') return ['videoSrc', 'src', 'url', 'relativePath', 'absolutePath', 'filePath', 'blob', 'file']
  if (kind === 'audio') return ['audioSrc', 'src', 'url', 'relativePath', 'absolutePath', 'filePath', 'blob', 'file']
  return ['fileSrc', 'fileUrl', 'src', 'url', 'relativePath', 'absolutePath', 'filePath', 'blob', 'file']
}

function describeReference(value: unknown) {
  if (value instanceof Blob) return `[${value instanceof File ? `File:${value.name}` : 'Blob'} ${value.type || 'application/octet-stream'} ${value.size} bytes]`
  if (typeof value === 'string') return value
  return value === undefined ? '(missing)' : String(value)
}

function isAbsolutePath(value: string) {
  return value.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(value) || /^file:\/\//i.test(value)
}

function normalizeRelativePath(value: string) {
  return value.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '')
}

async function readRelativeFile(root: FileSystemDirectoryHandle, relativePath: string) {
  const segments = normalizeRelativePath(relativePath).split('/').filter(Boolean)
  const fileName = segments.pop()
  if (!fileName || segments.some((segment) => segment === '..')) throw new Error('相对路径不安全')
  let directory = root
  for (const segment of segments) directory = await directory.getDirectoryHandle(segment)
  return (await directory.getFileHandle(fileName)).getFile()
}

function dataUrlToBlob(dataUrl: string) {
  const separator = dataUrl.indexOf(',')
  if (separator < 0) throw new Error('base64/data URL 格式无效')
  const meta = dataUrl.slice(5, separator)
  const payload = dataUrl.slice(separator + 1)
  const mimeType = meta.split(';')[0] || 'application/octet-stream'
  if (meta.includes(';base64')) {
    const binary = atob(payload)
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
    return new Blob([bytes], { type: mimeType })
  }
  return new Blob([decodeURIComponent(payload)], { type: mimeType })
}

async function blobToDataUrl(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
  }
  return `data:${blob.type || 'application/octet-stream'};base64,${btoa(binary)}`
}

async function stableAssetId(kind: LegacyMigrationAssetKind, blob: Blob) {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${kind}-${hex.slice(0, 24)}`
}

function extensionForMimeType(mimeType: string, fallback: string) {
  const known: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'audio/mpeg': 'mp3',
    'audio/mp4': 'm4a',
    'audio/wav': 'wav',
    'audio/ogg': 'ogg',
    'application/pdf': 'pdf',
  }
  return known[mimeType] ?? (mimeType.split('/')[1]?.replace(/[^a-zA-Z0-9]/g, '') || fallback)
}

function relativePathForAsset(kind: LegacyMigrationAssetKind, assetId: string, mimeType: string) {
  const extension = extensionForMimeType(mimeType, kind === 'image' ? 'png' : kind === 'video' ? 'mp4' : 'bin')
  if (kind === 'image') return `assets/images/${assetId}/full.${extension}`
  if (kind === 'video') return `assets/videos/${assetId}.${extension}`
  return `assets/files/${assetId}.${extension}`
}

async function resolveNodeSource(options: {
  boardId: string
  node: Node<StoredNodeData>
  kind: LegacyMigrationAssetKind
  sourceDirectoryHandle?: FileSystemDirectoryHandle | null
  replacements?: LegacyMigrationReplacementMap
}): Promise<ResolvedSource | { missing: LegacyMigrationMissingAsset }> {
  const data = options.node.data as Record<string, unknown>
  const existingAssetId = typeof data.assetId === 'string' ? data.assetId : ''
  const assetIdReplacement = existingAssetId
    ? options.replacements?.[legacyMigrationMissingAssetKey({
        boardId: options.boardId,
        nodeId: options.node.id,
        assetField: 'assetId',
      })]
    : undefined
  if (assetIdReplacement) {
    return {
      blob: assetIdReplacement,
      originalReference: existingAssetId,
      assetField: 'assetId',
      fileName: assetIdReplacement instanceof File ? assetIdReplacement.name : undefined,
    }
  }
  for (const field of sourceFieldsForKind(options.kind)) {
    const value = data[field]
    if (value === undefined || value === null || value === '') continue
    const issueKey = legacyMigrationMissingAssetKey({ boardId: options.boardId, nodeId: options.node.id, assetField: field })
    const replacement = options.replacements?.[issueKey]
    if (replacement) return { blob: replacement, originalReference: describeReference(value), assetField: field, fileName: replacement instanceof File ? replacement.name : undefined }
    try {
      if (value instanceof Blob) return { blob: value, originalReference: describeReference(value), assetField: field, fileName: value instanceof File ? value.name : undefined }
      if (typeof value !== 'string') throw new Error('资产引用不是可读取的 Blob/File/字符串')
      if (value.startsWith('data:')) return { blob: dataUrlToBlob(value), originalReference: value.slice(0, 96), assetField: field }
      if (isAbsolutePath(value)) throw new Error('Web 无权直接读取绝对路径；需要用户重新定位文件')
      if (field === 'relativePath' || (!/^[a-z]+:/i.test(value) && options.sourceDirectoryHandle)) {
        if (!options.sourceDirectoryHandle) throw new Error('旧项目目录句柄不可用，无法读取相对路径')
        const file = await readRelativeFile(options.sourceDirectoryHandle, value)
        return { blob: file, originalReference: value, assetField: field, fileName: file.name }
      }
      if (/^(blob:|https?:)/i.test(value)) {
        const response = await fetch(value)
        if (!response.ok) throw new Error(`读取 URL 失败：HTTP ${response.status}`)
        return { blob: await response.blob(), originalReference: value, assetField: field }
      }
      throw new Error('不支持的旧资产引用')
    } catch (error) {
      return {
        missing: {
          boardId: options.boardId,
          nodeId: options.node.id,
          assetField: field,
          originalReference: describeReference(value),
          failureReason: error instanceof Error ? error.message : '无法读取资产二进制',
        } satisfies LegacyMigrationMissingAsset,
      }
    }
  }
  return {
    missing: {
      boardId: options.boardId,
      nodeId: options.node.id,
      assetField: existingAssetId ? 'assetId' : 'source',
      originalReference: existingAssetId || '(missing)',
      failureReason: existingAssetId ? 'assetId 对应的真实二进制不存在' : '节点没有可读取的资产来源',
    } satisfies LegacyMigrationMissingAsset,
  }
}

function placeholderBlob(issue: LegacyMigrationMissingAsset) {
  return new Blob([
    `FLOW WHITEBOARD MISSING ASSET\nboardId=${issue.boardId}\nnodeId=${issue.nodeId}\nfield=${issue.assetField}\nreference=${issue.originalReference}\nreason=${issue.failureReason}\n`,
  ], { type: 'text/plain' })
}

function cloneSummary(summary: StoredFlowSummary, document: StoredFlowDocument): StoredFlowSummary {
  return {
    ...summary,
    id: document.id,
    title: document.title,
    updatedAt: document.updatedAt,
    canvasColor: document.canvasColor,
    nodeCount: document.nodes.length,
    edgeCount: document.edges.length,
  }
}

function containsForbiddenReference(value: unknown, key = ''): boolean {
  if (typeof value === 'string') {
    if (value.startsWith('blob:')) return true
    return forbiddenSourceFields.includes(key as typeof forbiddenSourceFields[number])
      && (isAbsolutePath(value) || /^(https?:|data:|file:)/i.test(value))
  }
  if (Array.isArray(value)) return value.some((entry) => containsForbiddenReference(entry, key))
  if (value && typeof value === 'object') {
    return Object.entries(value).some(([entryKey, entry]) => containsForbiddenReference(entry, entryKey))
  }
  return false
}

function verifyLoadedMigration(options: {
  loaded: LoadedProjectDirectory
  expected: StoredFlowProjectSnapshot
  targetProjectId: string
}) {
  if (options.loaded.manifest.id !== options.targetProjectId || options.loaded.snapshot.id !== options.targetProjectId) throw new Error('迁移后 projectId 校验失败')
  if (options.loaded.manifest.schemaVersion !== WHITEBOARD_PROJECT_SCHEMA_VERSION) throw new Error('迁移后 project schemaVersion 校验失败')
  if (options.loaded.snapshot.boards.length !== options.expected.boards.length) throw new Error('迁移后 board 数量校验失败')
  const assets = new Set([
    ...options.loaded.imageAssets.map((asset) => asset.id),
    ...options.loaded.videoAssets.map((asset) => asset.id),
    ...(options.loaded.binaryAssets ?? []).map((asset) => asset.id),
  ])
  for (const expectedBoard of options.expected.boards) {
    const board = options.loaded.snapshot.boards.find((candidate) => candidate.document.id === expectedBoard.document.id)
    if (!board) throw new Error(`迁移后缺少 board：${expectedBoard.document.id}`)
    if (board.document.schemaVersion !== WHITEBOARD_BOARD_SCHEMA_VERSION) throw new Error(`board schemaVersion 校验失败：${board.document.id}`)
    if (board.document.nodes.length !== expectedBoard.document.nodes.length || board.document.edges.length !== expectedBoard.document.edges.length) throw new Error(`board node/edge 数量校验失败：${board.document.id}`)
    if (containsForbiddenReference(board.document)) throw new Error(`board JSON 仍包含临时、绝对或外部资产引用：${board.document.id}`)
    for (const node of board.document.nodes) {
      const kind = assetKindForNode(node)
      if (!kind) continue
      const data = node.data as Record<string, unknown>
      if (typeof data.assetId !== 'string' || !assets.has(data.assetId)) throw new Error(`节点资产未进入 assets/index.json：${board.document.id}/${node.id} assetId=${String(data.assetId)} indexed=${Array.from(assets).join(',')}`)
      if (typeof data.relativePath !== 'string' || !data.relativePath.startsWith('assets/')) throw new Error(`节点资产 relativePath 无效：${board.document.id}/${node.id}`)
    }
  }
}

export async function migrateLegacyProjectToCurrentFormat(
  options: LegacyProjectMigrationOptions,
): Promise<LegacyProjectMigrationSuccess | LegacyProjectMigrationFailure> {
  if (!(await isDirectoryHandleEmpty(options.targetDirectoryHandle))) {
    return { status: 'failed', stage: 'target-not-empty', message: '迁移目标目录必须为空，旧项目不会被原地修改。' }
  }
  const imageAssetsById = new Map((options.imageAssets ?? []).map((asset) => [asset.id, asset]))
  const videoAssetsById = new Map((options.videoAssets ?? []).map((asset) => [asset.id, asset]))
  const binaryAssetsById = new Map((options.binaryAssets ?? []).map((asset) => [asset.id, asset]))
  const migratedImageAssets = new Map<string, StoredImageAssetRecord>()
  const migratedVideoAssets = new Map<string, PortableVideoAssetRecord>()
  const migratedBinaryAssets = new Map<string, PortableProjectBinaryAssetRecord>()
  const missingAssets: LegacyMigrationMissingAsset[] = []
  let placeholderCount = 0

  const migratedBoards = [] as StoredFlowProjectSnapshot['boards']
  for (const board of structuredClone(options.sourceSnapshot.boards)) {
    const migratedNodes: Array<Node<StoredNodeData>> = []
    for (const node of board.document.nodes) {
      const kind = assetKindForNode(node)
      if (!kind) {
        migratedNodes.push(node)
        continue
      }
      const data = node.data as Record<string, unknown>
      const existingAssetId = typeof data.assetId === 'string' && data.assetId.trim() ? data.assetId.trim() : ''
      let migratedAsset: MigratedAsset | null = null
      if (existingAssetId && kind === 'image' && imageAssetsById.has(existingAssetId)) {
        const imageAsset = imageAssetsById.get(existingAssetId)!
        migratedAsset = { assetId: existingAssetId, relativePath: relativePathForAsset(kind, existingAssetId, imageAsset.mimeType), imageAsset }
      } else if (existingAssetId && kind === 'video' && videoAssetsById.has(existingAssetId)) {
        const videoAsset = videoAssetsById.get(existingAssetId)!
        migratedAsset = { assetId: existingAssetId, relativePath: relativePathForAsset(kind, existingAssetId, videoAsset.mimeType), videoAsset }
      } else if (existingAssetId && (kind === 'audio' || kind === 'file') && binaryAssetsById.has(existingAssetId)) {
        const binaryAsset = binaryAssetsById.get(existingAssetId)!
        migratedAsset = { assetId: existingAssetId, relativePath: binaryAsset.relativePath || relativePathForAsset(kind, existingAssetId, binaryAsset.mimeType), binaryAsset }
      } else {
        const source = await resolveNodeSource({ boardId: board.document.id, node, kind, sourceDirectoryHandle: options.sourceDirectoryHandle, replacements: options.replacements })
        if ('missing' in source) {
          if (options.missingPolicy !== 'placeholder') {
            missingAssets.push(source.missing)
            migratedNodes.push(node)
            continue
          }
          const blob = placeholderBlob(source.missing)
          const assetId = await stableAssetId('file', blob)
          const dataUrl = await blobToDataUrl(blob)
          const binaryAsset: PortableProjectBinaryAssetRecord = {
            id: assetId,
            kind: 'file',
            mimeType: blob.type,
            fileName: `${assetId}.missing.txt`,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            dataUrl,
            relativePath: relativePathForAsset('file', assetId, blob.type),
          }
          migratedAsset = { assetId, relativePath: binaryAsset.relativePath!, binaryAsset, missingPlaceholder: source.missing }
          placeholderCount += 1
        } else {
          const assetId = existingAssetId || await stableAssetId(kind, source.blob)
          const mimeType = source.blob.type || (kind === 'image' ? 'image/png' : kind === 'video' ? 'video/mp4' : 'application/octet-stream')
          const dataUrl = await blobToDataUrl(source.blob)
          const timestamp = new Date().toISOString()
          if (kind === 'image') {
            const imageAsset: StoredImageAssetRecord = {
              id: assetId,
              schemaVersion: 7,
              mimeType,
              naturalWidth: typeof data.naturalWidth === 'number' ? data.naturalWidth : 1,
              naturalHeight: typeof data.naturalHeight === 'number' ? data.naturalHeight : 1,
              createdAt: timestamp,
              updatedAt: timestamp,
              variants: { thumb: dataUrl, medium: dataUrl, full: dataUrl },
            }
            migratedAsset = { assetId, relativePath: relativePathForAsset(kind, assetId, mimeType), imageAsset }
          } else if (kind === 'video') {
            const videoAsset: PortableVideoAssetRecord = {
              id: assetId,
              mimeType,
              naturalWidth: typeof data.naturalWidth === 'number' ? data.naturalWidth : 1920,
              naturalHeight: typeof data.naturalHeight === 'number' ? data.naturalHeight : 1080,
              duration: typeof data.duration === 'number' ? data.duration : 0,
              createdAt: timestamp,
              updatedAt: timestamp,
              posterSrc: typeof data.posterSrc === 'string' && data.posterSrc.startsWith('data:') ? data.posterSrc : '',
              dataUrl,
            }
            migratedAsset = { assetId, relativePath: relativePathForAsset(kind, assetId, mimeType), videoAsset }
          } else {
            const binaryAsset: PortableProjectBinaryAssetRecord = {
              id: assetId,
              kind,
              mimeType,
              fileName: source.fileName || `${assetId}.${extensionForMimeType(mimeType, 'bin')}`,
              createdAt: timestamp,
              updatedAt: timestamp,
              dataUrl,
              relativePath: relativePathForAsset(kind, assetId, mimeType),
            }
            migratedAsset = { assetId, relativePath: binaryAsset.relativePath!, binaryAsset }
          }
        }
      }
      if (!migratedAsset) continue
      if (migratedAsset.imageAsset) {
        const previous = migratedImageAssets.get(migratedAsset.assetId)
        if (previous && previous.variants.full !== migratedAsset.imageAsset.variants.full) throw new Error(`旧图片 assetId 冲突：${migratedAsset.assetId}`)
        migratedImageAssets.set(migratedAsset.assetId, migratedAsset.imageAsset)
      }
      if (migratedAsset.videoAsset) {
        const previous = migratedVideoAssets.get(migratedAsset.assetId)
        if (previous && previous.dataUrl !== migratedAsset.videoAsset.dataUrl) throw new Error(`旧视频 assetId 冲突：${migratedAsset.assetId}`)
        migratedVideoAssets.set(migratedAsset.assetId, migratedAsset.videoAsset)
      }
      if (migratedAsset.binaryAsset) {
        const previous = migratedBinaryAssets.get(migratedAsset.assetId)
        if (previous && previous.dataUrl !== migratedAsset.binaryAsset.dataUrl) throw new Error(`旧二进制 assetId 冲突：${migratedAsset.assetId}`)
        migratedBinaryAssets.set(migratedAsset.assetId, migratedAsset.binaryAsset)
      }
      const nextData: Record<string, unknown> = { ...data, assetId: migratedAsset.assetId, relativePath: migratedAsset.relativePath }
      for (const field of forbiddenSourceFields) delete nextData[field]
      delete nextData.posterSrc
      if (migratedAsset.missingPlaceholder) nextData.migrationMissingAsset = {
        originalReference: migratedAsset.missingPlaceholder.originalReference,
        reason: migratedAsset.missingPlaceholder.failureReason,
      }
      migratedNodes.push({ ...node, data: nextData as StoredNodeData })
    }
    const document: StoredFlowDocument = {
      ...board.document,
      schemaVersion: WHITEBOARD_BOARD_SCHEMA_VERSION,
      revision: 0,
      nodes: normalizePersistentNodes(migratedNodes),
      edges: normalizePersistentEdges(board.document.edges),
    }
    migratedBoards.push({ document, summary: cloneSummary(board.summary, document) })
  }

  if (missingAssets.length > 0) throw new LegacyMigrationMissingAssetsError(missingAssets)
  const migratedSnapshot: StoredFlowProjectSnapshot = {
    ...structuredClone(options.sourceSnapshot),
    id: options.targetProjectId,
    title: options.targetProjectTitle?.trim() || options.sourceSnapshot.title,
    updatedAt: new Date().toISOString(),
    boards: migratedBoards,
  }
  const documents = migratedBoards.map((board) => board.document)
  const activeDocument = documents.find((document) => document.id === migratedSnapshot.lastFlowId) ?? documents[0] ?? null
  const saveResult = await (options.save ?? saveCurrentProject)({
    directoryHandle: options.targetDirectoryHandle,
    projectId: migratedSnapshot.id,
    projectTitle: migratedSnapshot.title,
    activeBoardId: activeDocument?.id ?? '',
    activeDocument,
    allDocuments: documents,
    folders: migratedSnapshot.folders,
    boardSummaries: migratedBoards.map((board) => board.summary),
    imageAssets: Array.from(migratedImageAssets.values()),
    videoAssets: Array.from(migratedVideoAssets.values()),
    binaryAssets: Array.from(migratedBinaryAssets.values()),
    dirtyBoardIds: documents.map((document) => document.id),
    saveKind: 'full-copy',
    revision: 1,
    expectedPreviousRevision: 0,
  })
  if (!saveResult.ok) return { status: 'failed', stage: 'save', message: saveResult.message, saveResult }
  try {
    const project = await (options.load ?? loadProjectFromDirectory)(options.targetDirectoryHandle)
    verifyLoadedMigration({ loaded: project, expected: migratedSnapshot, targetProjectId: migratedSnapshot.id })
    return {
      status: 'success',
      project,
      migratedSnapshot,
      assetCount: migratedImageAssets.size + migratedVideoAssets.size + migratedBinaryAssets.size,
      placeholderCount,
    }
  } catch (error) {
    return { status: 'failed', stage: 'verify', message: error instanceof Error ? error.message : '迁移完成验证失败' }
  }
}

export function formatLegacyMigrationMissingAssets(missingAssets: LegacyMigrationMissingAsset[]) {
  return missingAssets.map((issue) => [
    `boardId=${issue.boardId}`,
    `nodeId=${issue.nodeId}`,
    `field=${issue.assetField}`,
    `reference=${issue.originalReference}`,
    `reason=${issue.failureReason}`,
  ].join(' | ')).join('\n')
}

export function hydrateProjectBinaryAssetSources(
  snapshot: StoredFlowProjectSnapshot,
  binaryAssets: PortableProjectBinaryAssetRecord[],
): StoredFlowProjectSnapshot {
  const assetsById = new Map(binaryAssets.map((asset) => [asset.id, asset]))
  if (assetsById.size === 0) return snapshot
  return {
    ...snapshot,
    boards: snapshot.boards.map((board) => ({
      ...board,
      document: {
        ...board.document,
        nodes: board.document.nodes.map((node) => {
          const data = node.data as Record<string, unknown>
          const asset = typeof data.assetId === 'string' ? assetsById.get(data.assetId) : undefined
          if (!asset) return node
          if (node.type === 'audioNode') return { ...node, data: { ...data, audioSrc: asset.dataUrl } as StoredNodeData }
          if (node.type === 'fileNode' || node.type === 'attachmentNode') return { ...node, data: { ...data, fileSrc: asset.dataUrl } as StoredNodeData }
          return node
        }),
      },
    })),
  }
}
