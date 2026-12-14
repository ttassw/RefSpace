import type { StoredFlowProjectSnapshot } from './flowStorage'
import type { ImageAssetVariant, StoredImageAssetRecord } from './imageAssetStorage'
import type { PortableVideoAssetRecord } from './videoAssetStorage'
import type { PortableProjectBinaryAssetRecord } from './projectDirectoryStorage'
import { withProjectSaveLock } from './projectSaveLock'

export const COLLABORATION_BACKUP_DIRECTORY = '.refspace-collaboration-backups'
const FORMAT = 'refspace-collaboration-backups'
const VERSION = 1
const LIMIT = 20
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
const BACKUP_ID = /^backup-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
const HASH = /^[a-f0-9]{64}$/
const variants: ImageAssetVariant[] = ['thumb', 'medium', 'full']
const mediaNodeKinds: Record<string, 'image' | 'video' | 'audio' | 'file' | undefined> = {
  imageNode: 'image', videoNode: 'video', audioNode: 'audio', fileNode: 'file', attachmentNode: 'file',
}

type ObjectValue = Record<string, unknown>
export type CollaborationBackupBundle = {
  snapshot: StoredFlowProjectSnapshot
  imageAssets: StoredImageAssetRecord[]
  videoAssets: PortableVideoAssetRecord[]
  binaryAssets: PortableProjectBinaryAssetRecord[]
}
export type BackupEntrySummary = {
  id: string
  projectId: string
  projectTitle: string
  label: string
  createdAt: string
  boardCount: number
  imageCount: number
  videoCount: number
  binaryCount: number
  /** Unique asset blob bytes; embedded document data remains in the snapshot. */
  totalAssetBytes: number
}
type BlobReference = { sha256: string; mimeType: string; byteLength: number }
type ArchivedImage = Omit<StoredImageAssetRecord, 'variants'> & { variants: Record<ImageAssetVariant, BlobReference> }
type ArchivedVideo = Omit<PortableVideoAssetRecord, 'dataUrl' | 'posterSrc'> & { data: BlobReference; poster: BlobReference | null }
type ArchivedBinary = Omit<PortableProjectBinaryAssetRecord, 'dataUrl'> & { data: BlobReference }
type ArchiveMarker = { format: typeof FORMAT; version: number; archiveId: string }
type IndexEntry = BackupEntrySummary & { manifestSha256: string }
type ArchiveIndex = { format: 'refspace-collaboration-backup-index'; version: number; archiveId: string; entries: IndexEntry[] }
type Checkpoint = {
  format: 'refspace-collaboration-backup'; version: number; archiveId: string
  summary: BackupEntrySummary; snapshot: StoredFlowProjectSnapshot
  imageAssets: ArchivedImage[]; videoAssets: ArchivedVideo[]; binaryAssets: ArchivedBinary[]
}
type Archive = { directory: FileSystemDirectoryHandle; marker: ArchiveMarker; index: ArchiveIndex; indexText: string | null }
type PermissionHandle = FileSystemDirectoryHandle & {
  queryPermission?: (options: { mode: 'readwrite' }) => Promise<PermissionState>
  requestPermission?: (options: { mode: 'readwrite' }) => Promise<PermissionState>
}
type IterableDirectory = FileSystemDirectoryHandle & { entries: () => AsyncIterableIterator<[string, FileSystemHandle]> }

function invalid(message: string): never { throw new Error(`项目备份已停止：${message}`) }
function object(value: unknown, label: string): ObjectValue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(`${label}无效`)
  return value as ObjectValue
}
function text(value: unknown, label: string, allowEmpty = false): string {
  if (typeof value !== 'string' || (!allowEmpty && !value.trim()) || value.includes('\0')) invalid(`${label}无效`)
  return value
}
function count(value: unknown, label: string): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0) invalid(`${label}无效`)
  return Number(value)
}
function mime(value: unknown, prefix = ''): string {
  const result = text(value, '媒体类型').toLowerCase()
  if (!/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(result) || !result.startsWith(prefix)) invalid('媒体类型不匹配')
  return result
}
function safeRelativePath(value: unknown) {
  if (typeof value !== 'string' || !value || /[\\:\0\r\n%]/.test(value)
    || value.split('/').some(part => !part || part === '.' || part === '..')) invalid('媒体路径无效')
}
function usableHandle(value: unknown): value is FileSystemDirectoryHandle {
  if (!value || typeof value !== 'object') return false
  const handle = value as FileSystemDirectoryHandle
  return handle.kind === 'directory' && typeof handle.getDirectoryHandle === 'function' && typeof handle.getFileHandle === 'function'
}
function sameSummary(left: BackupEntrySummary, right: BackupEntrySummary) {
  return JSON.stringify(summary(left)) === JSON.stringify(summary(right))
}
function summary(input: unknown): BackupEntrySummary {
  const value = object(input, '备份条目')
  const id = text(value.id, '备份 ID')
  if (!BACKUP_ID.test(id)) invalid('备份 ID 无效')
  const createdAt = text(value.createdAt, '备份时间')
  if (!Number.isFinite(Date.parse(createdAt))) invalid('备份时间无效')
  return { id, projectId: text(value.projectId, '项目 ID'), projectTitle: text(value.projectTitle, '项目名称', true),
    label: text(value.label, '备份名称'), createdAt,
    boardCount: count(value.boardCount, '白板数'), imageCount: count(value.imageCount, '图片数'),
    videoCount: count(value.videoCount, '视频数'), binaryCount: count(value.binaryCount, '附件数'), totalAssetBytes: count(value.totalAssetBytes, '资产字节数') }
}
function validateSnapshot(input: unknown): asserts input is StoredFlowProjectSnapshot {
  const snapshot = object(input, '项目快照')
  text(snapshot.id, '项目 ID'); text(snapshot.title, '项目名称', true); text(snapshot.updatedAt, '项目时间', true)
  if (!Array.isArray(snapshot.boards) || !Array.isArray(snapshot.folders)) invalid('项目结构无效')
  const boardIds = new Set<string>(), folderIds = new Set<string>()
  for (const inputFolder of snapshot.folders) {
    const folder = object(inputFolder, '文件夹'), id = text(folder.id, '文件夹 ID')
    if (folderIds.has(id)) invalid('文件夹 ID 重复')
    folderIds.add(id)
  }
  for (const inputBoard of snapshot.boards) {
    const board = object(inputBoard, '白板'), document = object(board.document, '白板文档'), meta = object(board.summary, '白板摘要')
    const id = text(document.id, '白板 ID')
    if (id !== meta.id || boardIds.has(id)) invalid('白板 ID 冲突')
    boardIds.add(id)
    if (!Array.isArray(document.nodes) || !Array.isArray(document.edges)) invalid('白板节点或连线无效')
    const nodeIds = new Set<string>(), edgeIds = new Set<string>()
    for (const inputNode of document.nodes) {
      const node = object(inputNode, '节点'), nodeId = text(node.id, '节点 ID')
      if (nodeIds.has(nodeId)) invalid('节点 ID 重复')
      nodeIds.add(nodeId); object(node.data, '节点内容')
    }
    for (const inputEdge of document.edges) {
      const edge = object(inputEdge, '连线'), edgeId = text(edge.id, '连线 ID')
      if (edgeIds.has(edgeId) || !nodeIds.has(String(edge.source)) || !nodeIds.has(String(edge.target))) invalid('连线引用无效')
      edgeIds.add(edgeId)
    }
  }
  if (snapshot.lastFlowId !== undefined && !boardIds.has(text(snapshot.lastFlowId, '当前白板 ID'))) invalid('当前白板不存在')
}
function uniqueRecords<T extends { id: string }>(records: T[], label: string): Map<string, T> {
  if (!Array.isArray(records)) invalid(`${label}列表无效`)
  const result = new Map<string, T>()
  for (const item of records) {
    const record = object(item, label), id = text(record.id, `${label} ID`)
    if (result.has(id)) invalid(`${label} ID 冲突：${id}`)
    result.set(id, item)
  }
  return result
}
function parseDataUrl(input: unknown, prefix = '') {
  const source = text(input, '媒体内容')
  const match = /^data:([^;,]+);base64,([a-z0-9+/]*={0,2})$/i.exec(source)
  if (!match) invalid('媒体必须包含完整的 base64 内容，不能只包含外部地址')
  const mimeType = mime(match[1], prefix)
  const encoded = match[2]
  const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0
  const length = encoded.length - padding, remainder = length % 4
  const last = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.indexOf(encoded[length - 1] ?? 'A')
  if (remainder === 1 || (padding > 0 && (encoded.length % 4 !== 0 || padding !== 4 - remainder))
    || (remainder === 2 && (last & 15) !== 0) || (remainder === 3 && (last & 3) !== 0)) invalid('媒体 base64 内容损坏')
  const byteLength = Math.floor(length * 3 / 4)
  if (prefix && !byteLength) invalid('媒体内容为空')
  return { encoded, mimeType, byteLength }
}
function decodeDataUrl(input: unknown, prefix = '') {
  const { encoded, mimeType } = parseDataUrl(input, prefix)
  let decoded: string
  try { decoded = atob(encoded) } catch { return invalid('媒体 base64 内容损坏') }
  const bytes = new Uint8Array(decoded.length)
  for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i)
  return { bytes, mimeType }
}
function dataUrl(bytes: Uint8Array, mimeType: string) {
  const parts: string[] = []
  for (let start = 0; start < bytes.length; start += 32768) parts.push(String.fromCharCode(...bytes.subarray(start, start + 32768)))
  return `data:${mimeType};base64,${btoa(parts.join(''))}`
}
async function sha256(bytes: Uint8Array) {
  if (!crypto.subtle) invalid('当前环境不支持安全备份校验')
  const hash = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}
function validateReferences(bundle: {
  snapshot: StoredFlowProjectSnapshot
  imageAssets: Array<{ id: string }>
  videoAssets: Array<{ id: string }>
  binaryAssets: Array<{ id: string; kind: string }>
}) {
  validateSnapshot(bundle.snapshot)
  const images = uniqueRecords(bundle.imageAssets, '图片'), videos = uniqueRecords(bundle.videoAssets, '视频'), binary = uniqueRecords(bundle.binaryAssets, '附件')
  const requireAsset = (id: unknown, kind: 'image' | 'video' | 'audio' | 'file') => {
    const key = text(id, '媒体引用 ID')
    const asset = kind === 'image' ? images.get(key) : kind === 'video' ? videos.get(key) : binary.get(key)
    if (!asset || ((kind === 'audio' || kind === 'file') && (!('kind' in asset) || asset.kind !== kind))) invalid(`缺少完整${kind}资源：${key}`)
  }
  for (const board of bundle.snapshot.boards) for (const node of board.document.nodes) {
    const data = node.data as ObjectValue
    const kind = mediaNodeKinds[node.type ?? '']
    if (kind) {
      if (typeof data.assetId === 'string' && data.assetId.trim()) requireAsset(data.assetId, kind)
      else {
        const source = kind === 'image' ? data.imageSrc : kind === 'video' ? data.videoSrc : kind === 'audio' ? data.audioSrc : data.fileSrc
        if (typeof source === 'string' && source) parseDataUrl(source, kind === 'file' ? '' : `${kind}/`)
        else if (data.relativePath || data.posterSrc || data.migrationMissingAsset) invalid(`节点 ${node.id} 只有外部媒体引用，无法完整备份`)
      }
    }
    if (node.type === 'diagramNode' && data.document) {
      const doc = object(data.document, '节点文档')
      if (!Array.isArray(doc.blocks)) invalid('节点文档块无效')
      for (const block of doc.blocks) if (object(block, '文档块').type === 'image') requireAsset(block.assetId, 'image')
    }
    if (node.type === 'audioProduction' && Array.isArray(data.candidates)) {
      for (const candidate of data.candidates) requireAsset(object(candidate, '音频候选').assetId, 'audio')
    }
    if (node.type === 'videoGeneration') {
      const inspectParts = (parts: unknown) => { if (Array.isArray(parts)) for (const part of parts) if (object(part, '生成引用').type === 'image') requireAsset(part.assetId, 'image') }
      inspectParts(data.parts)
      if (Array.isArray(data.jobs)) for (const item of data.jobs) {
        const job = object(item, '生成任务')
        if (job.inputSnapshot) {
          const input = object(job.inputSnapshot, '生成输入')
          inspectParts(input.parts)
          if (Array.isArray(input.images)) for (const image of input.images) requireAsset(object(image, '生成图片').assetId, 'image')
        }
      }
    }
  }
  return { images, videos, binary }
}

async function optionalFile(directory: FileSystemDirectoryHandle, name: string) {
  try { return await directory.getFileHandle(name) }
  catch (error) { if (error instanceof DOMException && error.name === 'NotFoundError') return null; throw error }
}
async function readText(directory: FileSystemDirectoryHandle, name: string) {
  const handle = await optionalFile(directory, name)
  if (!handle) return null
  const bytes = await (await handle.getFile()).arrayBuffer()
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) }
  catch { return invalid('归档文本编码损坏') }
}
async function writeFile(directory: FileSystemDirectoryHandle, name: string, contents: string | Uint8Array, exclusive = false) {
  const previous = await optionalFile(directory, name)
  if (exclusive && previous) invalid('备份 ID 或资产文件发生冲突，未覆盖已有文件')
  const handle = previous ?? await directory.getFileHandle(name, { create: true })
  let writable: FileSystemWritableFileStream | undefined
  try { writable = await handle.createWritable(); await writable.write(contents as FileSystemWriteChunkType); await writable.close() }
  catch (error) {
    await writable?.abort().catch(() => undefined)
    if (!previous) await directory.removeEntry(name).catch(() => undefined)
    throw error
  }
}
function parseJson(value: string, label: string): unknown {
  try { return JSON.parse(value) } catch { return invalid(`${label}损坏，保留现场且未覆盖`) }
}
function parseIndex(value: unknown, marker: ArchiveMarker): ArchiveIndex {
  const index = object(value, '归档索引')
  if (index.format !== 'refspace-collaboration-backup-index' || index.version !== VERSION || index.archiveId !== marker.archiveId || !Array.isArray(index.entries)) invalid('归档索引格式不兼容或身份不匹配')
  const ids = new Set<string>()
  const entries = index.entries.map(input => {
    const entry = object(input, '索引条目'), result = summary(entry)
    if (ids.has(result.id) || typeof entry.manifestSha256 !== 'string' || !HASH.test(entry.manifestSha256)) invalid('索引 ID 或校验值无效')
    ids.add(result.id)
    return { ...result, manifestSha256: entry.manifestSha256 }
  })
  return { format: 'refspace-collaboration-backup-index', version: VERSION, archiveId: marker.archiveId, entries }
}
async function archiveAt(handle: FileSystemDirectoryHandle, create: boolean): Promise<Archive | null> {
  if (!usableHandle(handle)) invalid('请选择已授权的本地备份目录')
  let directory: FileSystemDirectoryHandle
  try { directory = await handle.getDirectoryHandle(COLLABORATION_BACKUP_DIRECTORY) }
  catch (error) {
    if (!(error instanceof DOMException) || error.name !== 'NotFoundError') throw error
    if (!create) return null
    directory = await handle.getDirectoryHandle(COLLABORATION_BACKUP_DIRECTORY, { create: true })
  }
  let markerText = await readText(directory, 'archive.json')
  if (markerText === null) {
    const iterable = directory as IterableDirectory
    if (typeof iterable.entries !== 'function' || !(await iterable.entries().next()).done || !create) invalid('已有目录不是可识别的备份归档')
    const marker: ArchiveMarker = { format: FORMAT, version: VERSION, archiveId: crypto.randomUUID() }
    markerText = JSON.stringify(marker)
    await writeFile(directory, 'archive.json', markerText, true)
    if (await readText(directory, 'archive.json') !== markerText) invalid('归档标识写入校验失败')
  }
  const input = object(parseJson(markerText, '归档标识'), '归档标识')
  if (input.format !== FORMAT || input.version !== VERSION || typeof input.archiveId !== 'string' || !UUID.test(input.archiveId)) invalid('已有归档格式不兼容，未写入')
  const marker = input as ArchiveMarker
  const indexText = await readText(directory, 'index.json')
  const index = indexText === null
    ? { format: 'refspace-collaboration-backup-index' as const, version: VERSION, archiveId: marker.archiveId, entries: [] }
    : parseIndex(parseJson(indexText, '归档索引'), marker)
  return { directory, marker, index, indexText }
}

export async function assertIndependentCollaborationBackupDirectory(target: FileSystemDirectoryHandle, source?: FileSystemDirectoryHandle) {
  if (!usableHandle(target)) invalid('备份目录句柄无效')
  if (!source) return
  if (!usableHandle(source) || typeof source.isSameEntry !== 'function' || typeof source.resolve !== 'function') invalid('无法验证备份目录与原项目相互独立，请重新选择目录')
  if (await source.isSameEntry(target) || await source.resolve(target) !== null) invalid('备份目录不能是原项目目录或它的子目录')
}
function blobReference(input: unknown, prefix = ''): BlobReference {
  const value = object(input, '资产引用')
  if (Object.keys(value).some(key => !['sha256', 'mimeType', 'byteLength'].includes(key)) || typeof value.sha256 !== 'string' || !HASH.test(value.sha256)) invalid('资产引用或路径无效')
  const byteLength = count(value.byteLength, '资产长度')
  if (prefix && byteLength === 0) invalid('媒体内容为空')
  return { sha256: value.sha256, mimeType: mime(value.mimeType, prefix), byteLength }
}
async function readBlob(directory: FileSystemDirectoryHandle, input: unknown, prefix = '') {
  const reference = blobReference(input, prefix)
  const blobs = await directory.getDirectoryHandle('blobs')
  const file = await (await blobs.getFileHandle(`${reference.sha256}.bin`)).getFile()
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.length !== reference.byteLength || await sha256(bytes) !== reference.sha256) invalid('资产内容损坏或缺失，未读取不完整备份')
  return { bytes, reference }
}
async function storeBlob(directory: FileSystemDirectoryHandle, value: unknown, prefix: string, verified: Map<string, number>): Promise<BlobReference> {
  const { bytes, mimeType } = decodeDataUrl(value, prefix)
  const reference = { sha256: await sha256(bytes), mimeType, byteLength: bytes.length }
  if (verified.get(reference.sha256) === bytes.length) return reference
  const blobs = await directory.getDirectoryHandle('blobs', { create: true })
  if (!await optionalFile(blobs, `${reference.sha256}.bin`)) await writeFile(blobs, `${reference.sha256}.bin`, bytes, true)
  await readBlob(directory, reference, prefix)
  return reference
}
function assetMetadata(value: unknown, kind: 'image' | 'video' | 'audio' | 'file') {
  const record = object(value, '资产元数据')
  text(record.id, '资产 ID'); text(record.createdAt, '资产创建时间', true); text(record.updatedAt, '资产更新时间', true)
  mime(record.mimeType, kind === 'file' ? '' : `${kind}/`)
  if (record.relativePath !== undefined && record.relativePath !== '') safeRelativePath(record.relativePath)
  if (kind === 'image' || kind === 'video') {
    for (const key of ['naturalWidth', 'naturalHeight', ...(kind === 'video' ? ['duration'] : [])]) {
      if (typeof record[key] !== 'number' || !Number.isFinite(record[key]) || Number(record[key]) < 0) invalid('媒体尺寸或时长无效')
    }
  } else text(record.fileName, '附件名称', true)
}
/** A complete self-contained bundle; validation does not allocate decoded video buffers. */
export function assertCompleteCollaborationBackupBundle(bundle: CollaborationBackupBundle): void {
  validateReferences(bundle)
  for (const image of bundle.imageAssets) {
    assetMetadata(image, 'image')
    for (const variant of variants) parseDataUrl(image.variants?.[variant], 'image/')
  }
  for (const video of bundle.videoAssets) {
    assetMetadata(video, 'video'); parseDataUrl(video.dataUrl, 'video/')
    if (video.posterSrc) parseDataUrl(video.posterSrc, 'image/')
  }
  for (const file of bundle.binaryAssets) {
    if (file.kind !== 'audio' && file.kind !== 'file') invalid('附件种类无效')
    assetMetadata(file, file.kind); parseDataUrl(file.dataUrl, file.kind === 'audio' ? 'audio/' : '')
  }
}
async function checkpointAt(archive: Archive, entry: IndexEntry): Promise<Checkpoint> {
  const checkpoints = await archive.directory.getDirectoryHandle('checkpoints')
  const raw = await readText(checkpoints, `${entry.id}.json`)
  if (raw === null || await sha256(new TextEncoder().encode(raw)) !== entry.manifestSha256) invalid('备份清单损坏或缺失')
  const value = object(parseJson(raw, '备份清单'), '备份清单')
  if (value.format !== 'refspace-collaboration-backup' || value.version !== VERSION || value.archiveId !== archive.marker.archiveId || !sameSummary(summary(value.summary), entry)) invalid('备份清单身份不匹配')
  validateSnapshot(value.snapshot)
  if (value.snapshot.id !== entry.projectId || value.snapshot.title !== entry.projectTitle || value.snapshot.boards.length !== entry.boardCount
    || !Array.isArray(value.imageAssets) || !Array.isArray(value.videoAssets) || !Array.isArray(value.binaryAssets)
    || value.imageAssets.length !== entry.imageCount || value.videoAssets.length !== entry.videoCount || value.binaryAssets.length !== entry.binaryCount) invalid('备份清单内容不匹配')
  const checkpoint = value as Checkpoint
  uniqueRecords(checkpoint.imageAssets, '图片'); uniqueRecords(checkpoint.videoAssets, '视频'); uniqueRecords(checkpoint.binaryAssets, '附件')
  const refs: BlobReference[] = []
  for (const image of checkpoint.imageAssets) {
    assetMetadata(image, 'image'); object(image.variants, '图片版本')
    for (const variant of variants) refs.push(blobReference(image.variants[variant], 'image/'))
  }
  for (const video of checkpoint.videoAssets) {
    assetMetadata(video, 'video'); refs.push(blobReference(video.data, 'video/'))
    if (video.poster !== null) refs.push(blobReference(video.poster, 'image/'))
  }
  for (const file of checkpoint.binaryAssets) {
    if (file.kind !== 'audio' && file.kind !== 'file') invalid('附件种类无效')
    assetMetadata(file, file.kind); refs.push(blobReference(file.data, file.kind === 'audio' ? 'audio/' : ''))
  }
  const unique = new Map<string, number>()
  for (const ref of refs) {
    if (unique.has(ref.sha256) && unique.get(ref.sha256) !== ref.byteLength) invalid('同一资产的长度记录发生冲突')
    unique.set(ref.sha256, ref.byteLength)
  }
  if (Array.from(unique.values()).reduce((total, length) => total + length, 0) !== entry.totalAssetBytes) invalid('资产长度汇总不匹配')
  validateReferences(checkpoint)
  return checkpoint
}

export async function writeCollaborationBackup(
  handle: FileSystemDirectoryHandle,
  input: CollaborationBackupBundle,
  options: { sourceDirectoryHandle?: FileSystemDirectoryHandle; label?: string; createdAt?: string } = {},
): Promise<BackupEntrySummary> {
  // Detach before the first await. Asset payloads are immutable strings: copying
  // their records avoids serializing every large video into another JSON string.
  if (!Array.isArray(input.imageAssets) || !Array.isArray(input.videoAssets) || !Array.isArray(input.binaryAssets)) invalid('资产列表无效')
  const bundle: CollaborationBackupBundle = {
    snapshot: JSON.parse(JSON.stringify(input.snapshot)) as StoredFlowProjectSnapshot,
    imageAssets: input.imageAssets.map(image => ({ ...image, variants: { ...image.variants } })),
    videoAssets: input.videoAssets.map(video => ({ ...video })),
    binaryAssets: input.binaryAssets.map(file => ({ ...file })),
  }
  assertCompleteCollaborationBackupBundle(bundle)
  const createdAt = options.createdAt === undefined ? new Date().toISOString() : options.createdAt
  if (!Number.isFinite(Date.parse(createdAt))) invalid('备份时间无效')
  if (!usableHandle(handle)) invalid('备份目录句柄无效')
  const permissionHandle = handle as PermissionHandle
  if (typeof permissionHandle.queryPermission === 'function' && await permissionHandle.queryPermission({ mode: 'readwrite' }) !== 'granted') invalid('备份目录需要授权，请点击授权后重试')
  await assertIndependentCollaborationBackupDirectory(handle, options.sourceDirectoryHandle)
  return withProjectSaveLock('collaboration-backup-archive', async () => {
    const archive = (await archiveAt(handle, true))!
    for (const entry of archive.index.entries) await checkpointAt(archive, entry)
    const id = `backup-${crypto.randomUUID()}`
    if (!BACKUP_ID.test(id) || archive.index.entries.some(entry => entry.id === id)) invalid('备份 ID 冲突')
    const checkpoints = await archive.directory.getDirectoryHandle('checkpoints', { create: true })
    if (await optionalFile(checkpoints, `${id}.json`)) invalid('备份 ID 已存在，未覆盖恢复点')
    const imageAssets: ArchivedImage[] = [], videoAssets: ArchivedVideo[] = [], binaryAssets: ArchivedBinary[] = []
    const blobs = new Map<string, number>()
    const encoded = new Map<string, BlobReference>()
    const put = async (value: unknown, prefix: string) => {
      if (typeof value === 'string' && encoded.has(value)) return blobReference(encoded.get(value)!, prefix)
      const ref = await storeBlob(archive.directory, value, prefix, blobs)
      blobs.set(ref.sha256, ref.byteLength)
      if (typeof value === 'string') encoded.set(value, ref)
      return ref
    }
    for (const image of bundle.imageAssets) {
      assetMetadata(image, 'image')
      const archivedVariants = {} as Record<ImageAssetVariant, BlobReference>
      for (const variant of variants) archivedVariants[variant] = await put(image.variants?.[variant], 'image/')
      imageAssets.push({ ...image, variants: archivedVariants })
    }
    for (const video of bundle.videoAssets) {
      assetMetadata(video, 'video')
      const { dataUrl: source, posterSrc, ...metadata } = video
      videoAssets.push({ ...metadata, data: await put(source, 'video/'), poster: posterSrc ? await put(posterSrc, 'image/') : null })
    }
    for (const file of bundle.binaryAssets) {
      if (file.kind !== 'audio' && file.kind !== 'file') invalid('附件种类无效')
      assetMetadata(file, file.kind)
      const { dataUrl: source, ...metadata } = file
      binaryAssets.push({ ...metadata, data: await put(source, file.kind === 'audio' ? 'audio/' : '') })
    }
    const entry: BackupEntrySummary = { id, projectId: bundle.snapshot.id, projectTitle: bundle.snapshot.title,
      label: options.label?.trim().slice(0, 200) || '项目备份', createdAt: new Date(createdAt).toISOString(),
      boardCount: bundle.snapshot.boards.length, imageCount: imageAssets.length, videoCount: videoAssets.length,
      binaryCount: binaryAssets.length, totalAssetBytes: Array.from(blobs.values()).reduce((a, b) => a + b, 0) }
    const checkpoint: Checkpoint = { format: 'refspace-collaboration-backup', version: VERSION, archiveId: archive.marker.archiveId,
      summary: entry, snapshot: bundle.snapshot, imageAssets, videoAssets, binaryAssets }
    const raw = JSON.stringify(checkpoint)
    await writeFile(checkpoints, `${id}.json`, raw, true)
    const published: IndexEntry = { ...entry, manifestSha256: await sha256(new TextEncoder().encode(raw)) }
    await checkpointAt(archive, published)
    const kept = new Map<string, number>()
    const entries = [published, ...archive.index.entries].filter(item => {
      const count = (kept.get(item.projectId) ?? 0) + 1; kept.set(item.projectId, count); return count <= LIMIT
    }).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    const index: ArchiveIndex = { ...archive.index, entries }
    const indexText = JSON.stringify(index)
    const current = await archiveAt(handle, false)
    if (!current || current.marker.archiveId !== archive.marker.archiveId || current.indexText !== archive.indexText) invalid('备份目录已被另一窗口更新，请重试')
    await writeFile(archive.directory, 'index.json', indexText)
    if (await readText(archive.directory, 'index.json') !== indexText) invalid('备份索引发布校验失败')
    // Retire old manifests only after publication; shared asset blobs are never deleted.
    for (const old of archive.index.entries) if (!entries.some(item => item.id === old.id)) {
      await checkpoints.removeEntry(`${old.id}.json`).catch(() => undefined)
    }
    return entry
  })
}

export async function listCollaborationBackups(handle: FileSystemDirectoryHandle): Promise<BackupEntrySummary[]> {
  const archive = await archiveAt(handle, false)
  if (!archive) return []
  const results: BackupEntrySummary[] = []
  for (const entry of archive.index.entries) { await checkpointAt(archive, entry); results.push(summary(entry)) }
  return results.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
}

export async function readCollaborationBackup(handle: FileSystemDirectoryHandle, id: string): Promise<CollaborationBackupBundle & { summary: BackupEntrySummary }> {
  if (!BACKUP_ID.test(id)) invalid('备份 ID 或路径无效')
  const archive = await archiveAt(handle, false)
  const entry = archive?.index.entries.find(item => item.id === id)
  if (!archive || !entry) invalid('备份不存在或尚未完成发布')
  const checkpoint = await checkpointAt(archive, entry)
  const cache = new Map<string, Promise<string>>()
  const load = (input: BlobReference, prefix: string) => {
    const ref = blobReference(input, prefix), key = `${ref.sha256}:${ref.mimeType}:${ref.byteLength}`
    if (!cache.has(key)) cache.set(key, readBlob(archive.directory, ref, prefix).then(({ bytes }) => dataUrl(bytes, ref.mimeType)))
    return cache.get(key)!
  }
  const imageAssets: StoredImageAssetRecord[] = [], videoAssets: PortableVideoAssetRecord[] = [], binaryAssets: PortableProjectBinaryAssetRecord[] = []
  for (const image of checkpoint.imageAssets) {
    const restored = {} as Record<ImageAssetVariant, string>
    for (const variant of variants) restored[variant] = await load(image.variants[variant], 'image/')
    imageAssets.push({ ...image, variants: restored })
  }
  for (const video of checkpoint.videoAssets) {
    const { data, poster, ...metadata } = video
    videoAssets.push({ ...metadata, dataUrl: await load(data, 'video/'), posterSrc: poster ? await load(poster, 'image/') : '' })
  }
  for (const file of checkpoint.binaryAssets) {
    const { data, ...metadata } = file
    binaryAssets.push({ ...metadata, dataUrl: await load(data, file.kind === 'audio' ? 'audio/' : '') })
  }
  const bundle = { snapshot: checkpoint.snapshot, imageAssets, videoAssets, binaryAssets }
  validateReferences(bundle)
  return { ...bundle, summary: summary(entry) }
}

const BINDING_DB = 'refspace-collaboration-backup-bindings'
const BINDING_STORE = 'directories'
function bindingDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('当前环境无法记住备份目录')); return }
    let settled = false
    const request = indexedDB.open(BINDING_DB, 1)
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(BINDING_STORE)) request.result.createObjectStore(BINDING_STORE) }
    request.onsuccess = () => { if (settled) request.result.close(); else { settled = true; resolve(request.result) } }
    request.onerror = () => { settled = true; reject(request.error ?? new Error('备份目录绑定读取失败')) }
    request.onblocked = () => { settled = true; reject(new Error('备份目录绑定数据库被占用')) }
  })
}
export async function getCollaborationBackupDirectory(projectId: string): Promise<FileSystemDirectoryHandle | null> {
  const key = text(projectId, '项目 ID')
  const db = await bindingDatabase()
  return new Promise((resolve, reject) => {
    let transaction: IDBTransaction, request: IDBRequest
    try { transaction = db.transaction(BINDING_STORE, 'readonly'); request = transaction.objectStore(BINDING_STORE).get(key) }
    catch (error) { db.close(); reject(error); return }
    let handle: FileSystemDirectoryHandle | null = null
    request.onsuccess = () => { handle = usableHandle(request.result) ? request.result : null }
    transaction.oncomplete = () => { db.close(); resolve(handle) }
    transaction.onerror = transaction.onabort = () => { db.close(); reject(transaction.error ?? new Error('备份目录绑定读取失败')) }
  })
}
export async function setCollaborationBackupDirectory(projectId: string, handle: FileSystemDirectoryHandle): Promise<void> {
  if (!usableHandle(handle)) invalid('备份目录句柄无效')
  const key = text(projectId, '项目 ID')
  const db = await bindingDatabase()
  return new Promise((resolve, reject) => {
    let transaction: IDBTransaction
    try { transaction = db.transaction(BINDING_STORE, 'readwrite'); transaction.objectStore(BINDING_STORE).put(handle, key) }
    catch (error) { db.close(); reject(error); return }
    transaction.oncomplete = () => { db.close(); resolve() }
    transaction.onerror = transaction.onabort = () => { db.close(); reject(transaction.error ?? new Error('备份目录绑定保存失败')) }
  })
}
export async function queryCollaborationBackupPermission(handle: FileSystemDirectoryHandle): Promise<PermissionState> {
  if (!usableHandle(handle)) invalid('备份目录句柄无效')
  return (handle as PermissionHandle).queryPermission?.({ mode: 'readwrite' }) ?? 'prompt'
}
/** Call only from an explicit user click, never from automatic restore/save. */
export async function requestCollaborationBackupPermission(handle: FileSystemDirectoryHandle): Promise<PermissionState> {
  const permission = await queryCollaborationBackupPermission(handle)
  return permission === 'granted' ? permission : (handle as PermissionHandle).requestPermission?.({ mode: 'readwrite' }) ?? 'denied'
}
