import { withProjectSaveLock } from './projectSaveLock'
import type { PortableProjectBinaryAssetRecord } from './projectDirectoryStorage'
import { hydrateProjectBinaryAssetSources } from './legacyProjectMigration'
import { collectDiagramImageAssetIds } from './diagramDocument'
import { mapMediaInBatches } from './mediaLoading'
import type { DesktopHost, ProjectRootToken } from '../platform'
import {
  buildBoardFileName,
  getPathSegments,
  joinRelativePath,
  parseBoardFileContent,
  sanitizePathSegment,
  serializeBoardDocumentFile,
} from './boardFileStorage'
import {
  parseFlowProjectSnapshotInput,
  type StoredFlowDocument,
  type StoredFlowFolder,
  type StoredFlowProjectSnapshot,
  type StoredFlowSummary,
  type StoredVideoNodeData,
} from './flowStorage'
import type { ImageAssetVariant, StoredImageAssetRecord } from './imageAssetStorage'
import {
  WHITEBOARD_ASSET_INDEX_FILENAME,
  WHITEBOARD_ASSETS_DIRECTORY,
  WHITEBOARD_BOARDS_DIRECTORY,
  WHITEBOARD_IMAGE_ASSET_BUNDLE_FILENAME,
  WHITEBOARD_IMAGE_ASSETS_DIRECTORY,
  WHITEBOARD_LEGACY_PROJECT_MANIFEST_FILENAME,
  WHITEBOARD_PROJECT_ENTRY_EXTENSION,
  WHITEBOARD_PROJECT_MANIFEST_FILENAME,
  WHITEBOARD_VIDEO_ASSET_BUNDLE_FILENAME,
  WHITEBOARD_VIDEO_ASSETS_DIRECTORY,
  createEmptyProjectManifest,
  normalizeProjectManifest,
  parseProjectManifestContent,
  serializeProjectManifest,
  type WhiteboardProjectManifest,
  type WhiteboardProjectManifestBoard,
  type WhiteboardProjectManifestFolder,
} from './projectManifestStorage'
import type { PortableVideoAssetRecord } from './videoAssetStorage'
import {
  PROJECT_SAVE_STAGING_DIRECTORY,
  PROJECT_SAVE_LOCK_FILENAME,
  PROJECT_SAVE_TRANSACTION_FILENAME,
  ProjectRecoveryRequiredError,
  ProjectLockedError,
  classifyProjectRecovery,
  collectTransactionBoardRevisions,
  damagedTransactionArchivePath,
  parseProjectSaveTransaction,
  parseProjectLockMetadata,
} from './projectPersistenceRecovery'

const LEGACY_PROJECT_FILE_EXTENSION = '.roleflow-project.json'
const LEGACY_PROJECT_FORMAT = 'role-flow-project-v1'
const ASSET_INDEX_FORMAT = 'whiteboard-assets-v1'
const TAURI_VIDEO_IPC_LIMIT_BYTES = 100 * 1024 * 1024

type ProjectAssetIndexImage = Omit<StoredImageAssetRecord, 'variants'> & {
  variants: StoredImageAssetRecord['variants']
}

type ProjectAssetIndexVideo = Omit<PortableVideoAssetRecord, 'dataUrl' | 'posterSrc'> & {
  dataPath: string
  posterPath?: string
}

type ProjectAssetIndex = {
  format: typeof ASSET_INDEX_FORMAT
  images: ProjectAssetIndexImage[]
  videos: ProjectAssetIndexVideo[]
  files?: Array<Omit<PortableProjectBinaryAssetRecord, 'dataUrl' | 'relativePath'> & { relativePath: string }>
}

type HostProjectAssetFilter = {
  imageAssetIds?: string[]
  videoAssetIds?: string[]
}

type LegacyProjectFile = {
  format: typeof LEGACY_PROJECT_FORMAT
  project: StoredFlowProjectSnapshot
  assets?: StoredImageAssetRecord[]
  videoAssets?: PortableVideoAssetRecord[]
}

type ProjectDirectorySavePerformanceLogger = {
  mark(stage: string, details?: Record<string, unknown>): void
  skip(stage: string, details?: Record<string, unknown>): void
  measure<T>(stage: string, operation: () => Promise<T>, details?: Record<string, unknown>): Promise<T>
}

export type LoadedHostProjectDirectory = {
  projectRoot: ProjectRootToken
  directoryName: string
  manifestPath: string
  manifest: WhiteboardProjectManifest
  snapshot: StoredFlowProjectSnapshot
  imageAssets: StoredImageAssetRecord[]
  videoAssets: PortableVideoAssetRecord[]
  binaryAssets?: PortableProjectBinaryAssetRecord[]
  boardPathMap: Record<string, string>
}

function measureProjectDirectorySaveStage<T>(
  perfLogger: ProjectDirectorySavePerformanceLogger | undefined,
  stage: string,
  operation: () => Promise<T>,
  details?: Record<string, unknown>,
) {
  return perfLogger
    ? perfLogger.measure(stage, operation, details)
    : operation()
}

function buildSummaryFromDocument(
  document: StoredFlowDocument,
  manifestBoard?: Partial<WhiteboardProjectManifestBoard>,
): StoredFlowSummary {
  return {
    id: document.id,
    title: document.title,
    updatedAt: document.updatedAt,
    pinned: !!manifestBoard?.pinned,
    order: typeof manifestBoard?.order === 'number' ? manifestBoard.order : 0,
    folderId: typeof manifestBoard?.folderId === 'string' && manifestBoard.folderId.trim().length > 0
      ? manifestBoard.folderId.trim()
      : undefined,
    canvasColor: document.canvasColor,
    nodeCount: document.nodes.length,
    edgeCount: document.edges.length,
    previewNodes: manifestBoard && 'previewNodes' in manifestBoard && Array.isArray((manifestBoard as { previewNodes?: unknown }).previewNodes)
      ? ((manifestBoard as { previewNodes?: StoredFlowSummary['previewNodes'] }).previewNodes ?? [])
      : [],
  }
}

function throwHostFailure(stage: string, path: string, error: string): never {
  throw new Error(`${stage} failed for ${path}: ${error}`)
}

function getHostFailureMessage(result: { status: string; message?: string; error?: { message?: string } }) {
  return result.status === 'cancelled'
    ? (result.message ?? 'Operation was cancelled')
    : (result.error?.message ?? result.status)
}

function assertNoHostFailure(result: { status: string; error?: { message?: string } }, stage: string, path: string) {
  if (result.status !== 'success') {
    throwHostFailure(stage, path, getHostFailureMessage(result))
  }
}

function normalizePath(path: string | undefined | null) {
  return path && path.trim().length > 0 ? joinRelativePath(path) : ''
}

function buildFolderPath(name: string) {
  return joinRelativePath(WHITEBOARD_BOARDS_DIRECTORY, sanitizePathSegment(name))
}

function buildBoardPath(document: Pick<StoredFlowDocument, 'id' | 'title'>, folderPath?: string) {
  return joinRelativePath(folderPath ?? WHITEBOARD_BOARDS_DIRECTORY, buildBoardFileName(document))
}

function ensureUniqueFolderPath(desiredPath: string, usedPaths: Set<string>) {
  let nextPath = desiredPath
  let suffix = 2

  while (usedPaths.has(nextPath)) {
    nextPath = `${desiredPath}-${suffix}`
    suffix += 1
  }

  usedPaths.add(nextPath)
  return nextPath
}

function ensureUniqueBoardPath(desiredPath: string, usedPaths: Set<string>) {
  let nextPath = desiredPath
  let suffix = 2

  while (usedPaths.has(nextPath)) {
    nextPath = desiredPath.replace(/\.board\.json$/i, `-${suffix}.board.json`)
    suffix += 1
  }

  usedPaths.add(nextPath)
  return nextPath
}

export function buildHostProjectEntryFileName(projectTitle: string) {
  return `${sanitizePathSegment(projectTitle || 'flow-whiteboard')}${WHITEBOARD_PROJECT_ENTRY_EXTENSION}`
}

function getExtensionFromMimeType(mimeType: string, fallback: string) {
  const normalized = mimeType.toLowerCase()

  if (normalized.includes('jpeg') || normalized.includes('jpg')) {
    return 'jpg'
  }

  if (normalized.includes('png')) {
    return 'png'
  }

  if (normalized.includes('webp')) {
    return 'webp'
  }

  if (normalized.includes('gif')) {
    return 'gif'
  }

  if (normalized.includes('mp4')) {
    return 'mp4'
  }

  if (normalized.includes('webm')) {
    return 'webm'
  }

  if (normalized.includes('quicktime')) {
    return 'mov'
  }

  return fallback
}

function getMimeTypeFromPath(relativePath: string, fallback = 'application/octet-stream') {
  const extension = relativePath.split('.').pop()?.toLowerCase()

  switch (extension) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'png':
      return 'image/png'
    case 'webp':
      return 'image/webp'
    case 'gif':
      return 'image/gif'
    case 'mp4':
      return 'video/mp4'
    case 'webm':
      return 'video/webm'
    case 'mov':
      return 'video/quicktime'
    default:
      return fallback
  }
}

function dataUrlToBytes(dataUrl: string) {
  const [meta, content] = dataUrl.split(',')

  if (!meta || !content) {
    throw new Error('Asset data URL is invalid.')
  }

  const binary = window.atob(content)
  const bytes = new Uint8Array(binary.length)

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }

  return bytes
}

function bytesToDataUrl(bytes: Uint8Array, mimeType: string) {
  let binary = ''
  const chunkSize = 0x8000

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.slice(offset, offset + chunkSize))
  }

  return `data:${mimeType};base64,${window.btoa(binary)}`
}

function isProjectAssetIndex(input: unknown): input is ProjectAssetIndex {
  return !!input &&
    typeof input === 'object' &&
    (input as ProjectAssetIndex).format === ASSET_INDEX_FORMAT &&
    Array.isArray((input as ProjectAssetIndex).images) &&
    Array.isArray((input as ProjectAssetIndex).videos)
}

function parseLegacyProjectFile(input: unknown) {
  if (!input || typeof input !== 'object') {
    return null
  }

  const parsedProject = input as Partial<LegacyProjectFile>

  if (parsedProject.format !== LEGACY_PROJECT_FORMAT) {
    return null
  }

  const snapshot = parseFlowProjectSnapshotInput(parsedProject.project)

  if (!snapshot) {
    return null
  }

  return {
    snapshot,
    imageAssets: Array.isArray(parsedProject.assets) ? parsedProject.assets : [],
    videoAssets: Array.isArray(parsedProject.videoAssets) ? parsedProject.videoAssets : [],
  }
}

export async function readHostTextFileOptional(
  host: DesktopHost,
  projectRoot: ProjectRootToken,
  relativePath: string,
) {
  const result = await host.readTextFile(projectRoot, relativePath)
  if (result.status === 'success') {
    return result.contents
  }

  const message = result.status === 'cancelled'
    ? (result.message ?? 'Operation was cancelled')
    : result.error.message
  const code = result.status === 'cancelled' ? 'cancelled' : result.error.code
  const path = result.status === 'cancelled' ? relativePath : (result.error.path ?? relativePath)

  if (/not[-_ ]?found/i.test(code) || /not found|no such file|could not be found/i.test(message)) {
    return null
  }

  throw Object.assign(new Error(message), { code, path })
}

async function readOptionalJsonFile<T>(
  host: DesktopHost,
  projectRoot: ProjectRootToken,
  relativePath: string,
) {
  const rawText = await readHostTextFileOptional(host, projectRoot, relativePath)

  if (!rawText) {
    return null
  }

  try {
    return JSON.parse(rawText) as T
  } catch {
    return null
  }
}

async function readFileAsDataUrl(
  host: DesktopHost,
  projectRoot: ProjectRootToken,
  relativePath: string,
  mimeType?: string,
) {
  const result = await host.readBinaryFile(projectRoot, relativePath)

  if (result.status !== 'success') {
    throwHostFailure('read-asset', relativePath, getHostFailureMessage(result))
  }

  return bytesToDataUrl(result.contents, mimeType ?? getMimeTypeFromPath(relativePath))
}

function toAssetIdFilter(assetIds?: string[]) {
  if (!assetIds) {
    return null
  }

  return new Set(assetIds.map((assetId) => assetId.trim()).filter(Boolean))
}

function includesRequestedAsset(assetId: string, filter: Set<string> | null) {
  return !filter || filter.has(assetId)
}

function collectDocumentHostAssetIds(document?: Pick<StoredFlowDocument, 'nodes'> | null): Required<HostProjectAssetFilter> {
  if (!document) {
    return {
      imageAssetIds: [],
      videoAssetIds: [],
    }
  }

  return {
    imageAssetIds: collectDiagramImageAssetIds(document.nodes),
    videoAssetIds: Array.from(new Set(
      document.nodes
        .filter((node) => node.type === 'videoNode')
        .map((node) => (node.data as StoredVideoNodeData).assetId)
        .filter((assetId): assetId is string => typeof assetId === 'string' && assetId.trim().length > 0),
    )),
  }
}

function collectActiveBoardHostAssetIds(snapshot: StoredFlowProjectSnapshot) {
  const activeDocument =
    snapshot.boards.find((board) => board.document.id === snapshot.lastFlowId)?.document ??
    snapshot.boards[0]?.document

  return collectDocumentHostAssetIds(activeDocument)
}

async function readHostProjectAssets(
  host: DesktopHost,
  projectRoot: ProjectRootToken,
  filter: HostProjectAssetFilter = {},
  includeBinary = false,
): Promise<{ imageAssets: StoredImageAssetRecord[]; videoAssets: PortableVideoAssetRecord[]; binaryAssets?: PortableProjectBinaryAssetRecord[] }> {
  const requestedImageAssetIds = toAssetIdFilter(filter.imageAssetIds)
  const requestedVideoAssetIds = toAssetIdFilter(filter.videoAssetIds)
  const assetIndex = await readOptionalJsonFile<ProjectAssetIndex>(
    host,
    projectRoot,
    joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_ASSET_INDEX_FILENAME),
  )

  if (!isProjectAssetIndex(assetIndex)) {
    const imageAssets = requestedImageAssetIds?.size === 0 ? [] : (await readOptionalJsonFile<StoredImageAssetRecord[]>(
      host,
      projectRoot,
      joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_IMAGE_ASSET_BUNDLE_FILENAME),
    )) ?? []
    const videoAssets = requestedVideoAssetIds?.size === 0 ? [] : (await readOptionalJsonFile<PortableVideoAssetRecord[]>(
      host,
      projectRoot,
      joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_VIDEO_ASSET_BUNDLE_FILENAME),
    )) ?? []

    return {
      imageAssets: Array.isArray(imageAssets)
        ? imageAssets.filter((asset) => includesRequestedAsset(asset.id, requestedImageAssetIds))
        : [],
      videoAssets: Array.isArray(videoAssets)
        ? videoAssets.filter((asset) => includesRequestedAsset(asset.id, requestedVideoAssetIds))
        : [],
    }
  }

  const imageAssets = await mapMediaInBatches(
    assetIndex.images.filter((asset) => includesRequestedAsset(asset.id, requestedImageAssetIds)),
      async (asset) => ({
        id: asset.id,
        schemaVersion: asset.schemaVersion,
        mimeType: asset.mimeType,
        naturalWidth: asset.naturalWidth,
        naturalHeight: asset.naturalHeight,
        createdAt: asset.createdAt,
        updatedAt: asset.updatedAt,
        variants: Object.fromEntries(
          await Promise.all(
            Object.entries(asset.variants).map(async ([variant, path]) => [
              variant,
              await readFileAsDataUrl(host, projectRoot, path, asset.mimeType),
            ] as const),
          ),
        ) as StoredImageAssetRecord['variants'],
      }),
  )

  const videoAssets = await mapMediaInBatches(
    assetIndex.videos.filter((asset) => includesRequestedAsset(asset.id, requestedVideoAssetIds)),
      async (asset) => ({
        id: asset.id,
        mimeType: asset.mimeType,
        naturalWidth: asset.naturalWidth,
        naturalHeight: asset.naturalHeight,
        duration: asset.duration,
        createdAt: asset.createdAt,
        updatedAt: asset.updatedAt,
        posterSrc: asset.posterPath
          ? await readFileAsDataUrl(host, projectRoot, asset.posterPath, getMimeTypeFromPath(asset.posterPath, 'image/jpeg'))
          : '',
        dataUrl: await readFileAsDataUrl(host, projectRoot, asset.dataPath, asset.mimeType),
      }),
  )

  const binaryAssets = includeBinary ? await Promise.all((assetIndex.files ?? []).map(async asset => ({ ...asset, dataUrl: await readFileAsDataUrl(host, projectRoot, asset.relativePath, asset.mimeType) }))) : []
  return {
    imageAssets,
    videoAssets,
    binaryAssets,
  }
}

export async function loadHostProjectAssetsById(options: {
  host: DesktopHost
  projectRoot: ProjectRootToken
  imageAssetIds?: string[]
  videoAssetIds?: string[]
}) {
  return readHostProjectAssets(options.host, options.projectRoot, {
    imageAssetIds: options.imageAssetIds,
    videoAssetIds: options.videoAssetIds,
  })
}

export async function writeHostProjectAssets(options: {
  host: DesktopHost
  projectRoot: ProjectRootToken
  imageAssets?: StoredImageAssetRecord[]
  videoAssets?: PortableVideoAssetRecord[]
  binaryAssets?: PortableProjectBinaryAssetRecord[]
  mode?: 'replace' | 'merge'
  perfLogger?: ProjectDirectorySavePerformanceLogger
}) {
  if (!options.imageAssets && !options.videoAssets && !options.binaryAssets) {
    options.perfLogger?.skip('writeProjectAssets', {
      reason: 'no-asset-options',
      imageCount: 0,
      videoCount: 0,
      skippedCount: 0,
    })
    return {
      stagedAssetCount: 0,
      writtenAssetCount: 0,
      skippedExistingAssetCount: 0,
      bytesWritten: 0,
    }
  }

  const imageAssets = options.imageAssets ?? []
  const videoAssets = options.videoAssets ?? []
  const perfLogger = options.perfLogger
  const imagesDirectory = joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_IMAGE_ASSETS_DIRECTORY)
  const videosDirectory = joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_VIDEO_ASSETS_DIRECTORY)
  const imageVariantCount = imageAssets.reduce((count, asset) => count + Object.keys(asset.variants).length, 0)
  const previousAssetIndex = options.mode === 'merge'
    ? await readOptionalJsonFile<ProjectAssetIndex>(
        options.host,
        options.projectRoot,
        joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_ASSET_INDEX_FILENAME),
      )
    : null
  const shouldMergeIndex = isProjectAssetIndex(previousAssetIndex)
  const imagesById = new Map<string, ProjectAssetIndexImage>(
    shouldMergeIndex ? previousAssetIndex.images.map((asset) => [asset.id, asset]) : [],
  )
  const videosById = new Map<string, ProjectAssetIndexVideo>(
    shouldMergeIndex ? previousAssetIndex.videos.map((asset) => [asset.id, asset]) : [],
  )
  const filesById = new Map((shouldMergeIndex ? previousAssetIndex.files ?? [] : []).map(asset => [asset.id, asset]))
  let writtenBinaryCount = 0
  let skippedBinaryCount = 0
  let skippedImageCount = 0
  let skippedVideoCount = 0
  let writtenImageCount = 0
  let writtenVideoCount = 0
  let bytesWritten = 0
  let indexChanged = options.mode !== 'merge'

  const verifyExistingBinary = async (relativePath: string, expectedBytes: Uint8Array) => {
    const result = await options.host.readBinaryFile(options.projectRoot, relativePath)
    if (result.status !== 'success' || result.contents.byteLength !== expectedBytes.byteLength) {
      throw new Error(`Asset id collision at ${relativePath}; existing immutable file differs.`)
    }
  }

  assertNoHostFailure(await options.host.createDirectory(options.projectRoot, imagesDirectory), 'create-directory', imagesDirectory)
  assertNoHostFailure(await options.host.createDirectory(options.projectRoot, videosDirectory), 'create-directory', videosDirectory)

  await measureProjectDirectorySaveStage(
    perfLogger,
    'write-image-variants',
    async () => {
      for (const asset of imageAssets) {
        const previousAsset = imagesById.get(asset.id)
        const previousVariantKeys = previousAsset ? Object.keys(previousAsset.variants).sort().join('|') : ''
        const nextVariantKeys = Object.keys(asset.variants).sort().join('|')
        const canReusePreviousAsset =
          options.mode === 'merge' &&
          previousAsset &&
          previousAsset.schemaVersion === asset.schemaVersion &&
          previousAsset.mimeType === asset.mimeType &&
          previousAsset.naturalWidth === asset.naturalWidth &&
          previousAsset.naturalHeight === asset.naturalHeight &&
          previousAsset.updatedAt === asset.updatedAt &&
          previousVariantKeys === nextVariantKeys

        if (canReusePreviousAsset) {
          await Promise.all(Object.entries(asset.variants).map(([variant, dataUrl]) => {
            const previousPath = previousAsset.variants[variant as ImageAssetVariant]
            if (!previousPath) {
              throw new Error(`Image asset index is missing variant ${variant}: ${asset.id}`)
            }
            return verifyExistingBinary(previousPath, dataUrlToBytes(dataUrl))
          }))
          skippedImageCount += 1
          continue
        }
        if (previousAsset) {
          throw new Error(`Image asset id collision: ${asset.id}`)
        }

        const assetDirectoryName = sanitizePathSegment(asset.id)
        const extension = getExtensionFromMimeType(asset.mimeType, 'jpg')
        const variants = Object.fromEntries(
          await Promise.all(
            Object.entries(asset.variants).map(async ([variant, dataUrl]) => {
              const variantPath = joinRelativePath(imagesDirectory, assetDirectoryName, `${variant}.${extension}`)
              const bytes = dataUrlToBytes(dataUrl)
              const writeResult = await options.host.writeBinaryFileAtomic(
                options.projectRoot,
                variantPath,
                bytes,
              )
              assertNoHostFailure(writeResult, 'write-image-variant', variantPath)
              bytesWritten += bytes.byteLength
              return [variant, variantPath] as const
            }),
          ),
        ) as StoredImageAssetRecord['variants']

        imagesById.set(asset.id, {
          id: asset.id,
          schemaVersion: asset.schemaVersion,
          mimeType: asset.mimeType,
          naturalWidth: asset.naturalWidth,
          naturalHeight: asset.naturalHeight,
          createdAt: asset.createdAt,
          updatedAt: asset.updatedAt,
          variants,
        })
        writtenImageCount += 1
        indexChanged = true
      }
    },
    {
      imageCount: imageAssets.length,
      variantCount: imageVariantCount,
      skippedCount: skippedImageCount,
    },
  )

  await measureProjectDirectorySaveStage(
    perfLogger,
    'write-videos',
    async () => {
      for (const asset of videoAssets) {
        const previousAsset = videosById.get(asset.id)
        const canReusePreviousAsset =
          options.mode === 'merge' &&
          previousAsset &&
          previousAsset.mimeType === asset.mimeType &&
          previousAsset.naturalWidth === asset.naturalWidth &&
          previousAsset.naturalHeight === asset.naturalHeight &&
          previousAsset.duration === asset.duration &&
          previousAsset.updatedAt === asset.updatedAt

        if (canReusePreviousAsset) {
          await verifyExistingBinary(previousAsset.dataPath, dataUrlToBytes(asset.dataUrl))
          if (asset.posterSrc) {
            if (!previousAsset.posterPath) {
              throw new Error(`Video asset index is missing poster path: ${asset.id}`)
            }
            await verifyExistingBinary(previousAsset.posterPath, dataUrlToBytes(asset.posterSrc))
          }
          skippedVideoCount += 1
          continue
        }
        if (previousAsset) {
          throw new Error(`Video asset id collision: ${asset.id}`)
        }

        const assetFileName = sanitizePathSegment(asset.id)
        const extension = getExtensionFromMimeType(asset.mimeType, 'mp4')
        const dataPath = joinRelativePath(videosDirectory, `${assetFileName}.${extension}`)
        const posterPath = asset.posterSrc
          ? joinRelativePath(videosDirectory, `${assetFileName}.poster.jpg`)
          : undefined
        const videoBytes = dataUrlToBytes(asset.dataUrl)

        if (options.host.runtime === 'tauri' && videoBytes.byteLength > TAURI_VIDEO_IPC_LIMIT_BYTES) {
          throw new Error(
            `Video asset ${asset.id} is too large for the current Tauri IPC save path. ` +
            'Large video project storage needs the next host-level copy/protocol migration.',
          )
        }

        assertNoHostFailure(
          await options.host.writeBinaryFileAtomic(options.projectRoot, dataPath, videoBytes),
          'write-video',
          dataPath,
        )
        bytesWritten += videoBytes.byteLength

        if (asset.posterSrc && posterPath) {
          const posterBytes = dataUrlToBytes(asset.posterSrc)
          assertNoHostFailure(
            await options.host.writeBinaryFileAtomic(options.projectRoot, posterPath, posterBytes),
            'write-video-poster',
            posterPath,
          )
          bytesWritten += posterBytes.byteLength
        }

        videosById.set(asset.id, {
          id: asset.id,
          mimeType: asset.mimeType,
          naturalWidth: asset.naturalWidth,
          naturalHeight: asset.naturalHeight,
          duration: asset.duration,
          createdAt: asset.createdAt,
          updatedAt: asset.updatedAt,
          dataPath,
          posterPath,
        })
        writtenVideoCount += 1
        indexChanged = true
      }
    },
    {
      videoCount: videoAssets.length,
      skippedCount: skippedVideoCount,
    },
  )

  for (const asset of options.binaryAssets ?? []) {
    const relativePath = asset.relativePath
    if (!relativePath || !relativePath.startsWith('assets/') || relativePath.includes('..') || relativePath.includes('\\')) throw new Error(`Invalid binary asset path: ${asset.id}`)
    const previous = filesById.get(asset.id)
    const bytes = dataUrlToBytes(asset.dataUrl)
    if (previous) {
      if (previous.relativePath !== relativePath || previous.mimeType !== asset.mimeType || previous.kind !== asset.kind) throw new Error(`Binary asset id collision: ${asset.id}`)
      const existing = await options.host.readBinaryFile(options.projectRoot, relativePath)
      if (existing.status !== 'success' || existing.contents.length !== bytes.length || existing.contents.some((value, index) => value !== bytes[index])) throw new Error(`Binary asset id collision: ${asset.id}`)
      skippedBinaryCount += 1
      continue
    }
    assertNoHostFailure(await options.host.createDirectory(options.projectRoot, relativePath.split('/').slice(0, -1).join('/')), 'create-directory', relativePath)
    assertNoHostFailure(await options.host.writeBinaryFileAtomic(options.projectRoot, relativePath, bytes), 'write-binary-asset', relativePath)
    const { dataUrl: _dataUrl, ...record } = asset
    void _dataUrl
    filesById.set(asset.id, { ...record, relativePath })
    writtenBinaryCount += 1
    bytesWritten += bytes.byteLength
    indexChanged = true
  }

  const assetIndex: ProjectAssetIndex = {
    format: ASSET_INDEX_FORMAT,
    images: Array.from(imagesById.values()),
    videos: Array.from(videosById.values()),
    files: Array.from(filesById.values()),
  }
  const indexPath = joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_ASSET_INDEX_FILENAME)

  if (indexChanged) {
    const serializedIndex = JSON.stringify(assetIndex, null, 2)
    await measureProjectDirectorySaveStage(
      perfLogger,
      'write-assets-index',
      async () => {
        const result = await options.host.writeTextFileAtomic(options.projectRoot, indexPath, serializedIndex)
        assertNoHostFailure(result, 'write-assets-index', indexPath)
      },
      {
        imageCount: assetIndex.images.length,
        videoCount: assetIndex.videos.length,
      },
    )
    bytesWritten += new TextEncoder().encode(serializedIndex).byteLength
  } else {
    perfLogger?.skip('write-assets-index', {
      reason: 'asset-index-unchanged',
      imageCount: assetIndex.images.length,
      videoCount: assetIndex.videos.length,
    })
  }

  const summary = {
    stagedAssetCount: imageAssets.length + videoAssets.length + (options.binaryAssets?.length ?? 0),
    writtenAssetCount: writtenImageCount + writtenVideoCount + writtenBinaryCount,
    skippedExistingAssetCount: skippedImageCount + skippedVideoCount + skippedBinaryCount,
    bytesWritten,
  }
  perfLogger?.mark('asset-write-summary', summary)
  return summary
}

function resolveFolderIdFromPath(manifest: WhiteboardProjectManifest, boardPath: string) {
  const boardDirectory = joinRelativePath(...getPathSegments(boardPath).slice(0, -1))
  if (!boardDirectory || boardDirectory === WHITEBOARD_BOARDS_DIRECTORY) {
    return undefined
  }

  const matchedFolder = manifest.folders.find((folder) => folder.path === boardDirectory)
  return matchedFolder?.id
}

function sortBoardsForRuntime(boards: Array<{ summary: StoredFlowSummary; document: StoredFlowDocument }>) {
  return [...boards].sort((left, right) => {
    if (left.summary.pinned !== right.summary.pinned) {
      return left.summary.pinned ? -1 : 1
    }

    if (left.summary.order !== right.summary.order) {
      return left.summary.order - right.summary.order
    }

    return left.summary.title.localeCompare(right.summary.title, 'zh-Hans-CN') || left.summary.id.localeCompare(right.summary.id)
  })
}

function buildSnapshotFromManifest(
  manifest: WhiteboardProjectManifest,
  boardEntries: Array<{ path: string; document: StoredFlowDocument }>,
) {
  const boardEntriesById = new Map<string, { path: string; document: StoredFlowDocument }>(
    boardEntries.map((entry) => [entry.document.id, entry]),
  )
  const boardEntriesByPath = new Map<string, { path: string; document: StoredFlowDocument }>(
    boardEntries.map((entry) => [entry.path, entry]),
  )

  const runtimeBoards: Array<{ summary: StoredFlowSummary; document: StoredFlowDocument }> = []
  const boardPathMap: Record<string, string> = {}

  for (const manifestBoard of manifest.boards) {
    const matchedEntry = boardEntriesByPath.get(manifestBoard.path) ?? boardEntriesById.get(manifestBoard.id)

    if (!matchedEntry) {
      continue
    }

    boardPathMap[matchedEntry.document.id] = matchedEntry.path
    runtimeBoards.push({
      summary: buildSummaryFromDocument(matchedEntry.document, {
        ...manifestBoard,
        folderId: manifestBoard.folderId ?? resolveFolderIdFromPath(manifest, matchedEntry.path),
      }),
      document: matchedEntry.document,
    })

    boardEntriesById.delete(matchedEntry.document.id)
    boardEntriesByPath.delete(matchedEntry.path)
  }

  let nextOrder = runtimeBoards.length
  for (const entry of boardEntries) {
    if (boardPathMap[entry.document.id]) {
      continue
    }

    const folderId = resolveFolderIdFromPath(manifest, entry.path)
    boardPathMap[entry.document.id] = entry.path
    runtimeBoards.push({
      summary: buildSummaryFromDocument(entry.document, {
        id: entry.document.id,
        title: entry.document.title,
        updatedAt: entry.document.updatedAt,
        order: nextOrder,
        pinned: false,
        folderId,
        path: entry.path,
      }),
      document: entry.document,
    })
    nextOrder += 1
  }

  const sortedBoards = sortBoardsForRuntime(runtimeBoards)
  const snapshot: StoredFlowProjectSnapshot = {
    id: manifest.id,
    title: manifest.title,
    updatedAt: manifest.updatedAt,
    lastFlowId: manifest.lastBoardId ?? sortedBoards[0]?.document.id,
    folders: manifest.folders.map((folder, index) => ({
      id: folder.id,
      name: folder.name,
      order: typeof folder.order === 'number' ? folder.order : index,
    })),
    boards: sortedBoards,
  }

  return {
    manifest,
    snapshot,
    boardPathMap,
  }
}

export async function readHostBoardDocumentFile(
  host: DesktopHost,
  projectRoot: ProjectRootToken,
  relativePath: string,
) {
  const result = await host.readTextFile(projectRoot, relativePath)

  if (result.status !== 'success') {
    throwHostFailure('read-board', relativePath, getHostFailureMessage(result))
  }

  return parseBoardFileContent(relativePath, result.contents)
}

export async function writeHostBoardDocumentFile(
  host: DesktopHost,
  projectRoot: ProjectRootToken,
  relativePath: string,
  document: StoredFlowDocument,
) {
  const result = await host.writeTextFileAtomic(projectRoot, relativePath, serializeBoardDocumentFile(document))
  assertNoHostFailure(result, 'write-board', relativePath)
}

async function readHostProjectManifest(
  host: DesktopHost,
  projectRoot: ProjectRootToken,
  relativePath: string,
) {
  const result = await host.readTextFile(projectRoot, relativePath)

  if (result.status !== 'success') {
    throwHostFailure('read-manifest', relativePath, getHostFailureMessage(result))
  }

  const manifest = parseProjectManifestContent(result.contents)

  if (!manifest) {
    throw new Error(`Project entry file is invalid: ${relativePath}`)
  }

  return manifest
}

async function findLegacyProjectInHostRoot(
  host: DesktopHost,
  projectRoot: ProjectRootToken,
  entryFileNames?: string[],
) {
  const legacyFiles = (entryFileNames ?? [])
    .filter((entryName) => entryName.toLowerCase().endsWith(LEGACY_PROJECT_FILE_EXTENSION))
    .sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'))

  for (const fileName of legacyFiles) {
    const rawText = await readHostTextFileOptional(host, projectRoot, fileName)

    if (!rawText) {
      continue
    }

    try {
      const legacyProject = parseLegacyProjectFile(JSON.parse(rawText))

      if (legacyProject) {
        return {
          fileName,
          legacyProject,
        }
      }
    } catch {
      // Keep looking for another legacy project file.
    }
  }

  return null
}

export async function findHostProjectManifestPath(options: {
  host: DesktopHost
  projectRoot: ProjectRootToken
  entryFileNames?: string[]
  preferredFileName?: string
  allowFallbackCreatePath?: boolean
}) {
  const candidates = Array.from(new Set([
    options.preferredFileName,
    ...(options.entryFileNames ?? [])
      .filter((entryName) => entryName.toLowerCase().endsWith(WHITEBOARD_PROJECT_ENTRY_EXTENSION))
      .sort((left, right) => left.localeCompare(right, 'zh-Hans-CN')),
    WHITEBOARD_LEGACY_PROJECT_MANIFEST_FILENAME,
    WHITEBOARD_PROJECT_MANIFEST_FILENAME,
  ].filter((entryName): entryName is string => !!entryName && entryName.trim().length > 0)))

  for (const fileName of candidates) {
    try {
      await readHostProjectManifest(options.host, options.projectRoot, fileName)
      return fileName
    } catch {
      // Keep looking for another project entry file or the fallback manifest.
    }
  }

  if (options.allowFallbackCreatePath) {
    return WHITEBOARD_PROJECT_MANIFEST_FILENAME
  }

  throw new Error('Project entry file was not found in the selected directory.')
}

export async function writeHostProjectEntryFile(options: {
  host: DesktopHost
  projectRoot: ProjectRootToken
  manifest: WhiteboardProjectManifest
  preferredFileName?: string
  shouldKeepPreferredFileName?: boolean
}) {
  const preferredFileName =
    options.shouldKeepPreferredFileName && options.preferredFileName?.endsWith(WHITEBOARD_PROJECT_ENTRY_EXTENSION)
      ? options.preferredFileName
      : buildHostProjectEntryFileName(options.manifest.title)
  const entryFileNames = Array.from(new Set([
    preferredFileName,
    WHITEBOARD_PROJECT_MANIFEST_FILENAME,
  ]))

  let lastError: unknown

  for (const fileName of entryFileNames) {
    try {
      const result = await options.host.writeTextFileAtomic(
        options.projectRoot,
        fileName,
        serializeProjectManifest(options.manifest),
      )
      assertNoHostFailure(result, 'write-manifest', fileName)

      if (
        options.host.runtime !== 'tauri' &&
        options.preferredFileName &&
        options.preferredFileName !== fileName &&
        options.preferredFileName.endsWith(WHITEBOARD_PROJECT_ENTRY_EXTENSION)
      ) {
        const removeResult = await options.host.removePath(options.projectRoot, options.preferredFileName)
        if (removeResult.status !== 'success') {
          console.info('[flow-whiteboard] host manifest cleanup skipped', removeResult)
        }
      }

      return fileName
    } catch (error) {
      lastError = error
    }
  }

  const message = lastError instanceof Error ? lastError.message : 'Unknown error'
  throw new Error(`Project entry file write failed: ${message}`)
}

export async function initializeHostProjectDirectory(options: {
  host: DesktopHost
  projectRoot: ProjectRootToken
  directoryName: string
  projectId: string
  projectTitle: string
  initialDocument: StoredFlowDocument
}) {
  assertNoHostFailure(await options.host.createDirectory(options.projectRoot, WHITEBOARD_BOARDS_DIRECTORY), 'create-directory', WHITEBOARD_BOARDS_DIRECTORY)
  assertNoHostFailure(await options.host.createDirectory(options.projectRoot, WHITEBOARD_ASSETS_DIRECTORY), 'create-directory', WHITEBOARD_ASSETS_DIRECTORY)

  const timestamp = new Date().toISOString()
  const manifest = createEmptyProjectManifest({
    id: options.projectId,
    title: options.projectTitle,
    createdAt: timestamp,
    updatedAt: timestamp,
  })
  const initialBoardPath = buildBoardPath(options.initialDocument)

  manifest.lastBoardId = options.initialDocument.id
  manifest.lastBoardPath = initialBoardPath
  manifest.boards = [
    {
      id: options.initialDocument.id,
      title: options.initialDocument.title,
      updatedAt: options.initialDocument.updatedAt,
      pinned: false,
      order: 0,
      path: initialBoardPath,
      canvasColor: options.initialDocument.canvasColor,
      revision: options.initialDocument.revision ?? 0,
    },
  ]

  const manifestPath = await writeHostProjectEntryFile({
    host: options.host,
    projectRoot: options.projectRoot,
    manifest,
  })
  await writeHostBoardDocumentFile(options.host, options.projectRoot, initialBoardPath, options.initialDocument)

  const loaded = buildSnapshotFromManifest(manifest, [{ path: initialBoardPath, document: options.initialDocument }])
  return {
    ...loaded,
    projectRoot: options.projectRoot,
    directoryName: options.directoryName,
    manifestPath,
    imageAssets: [],
    videoAssets: [],
  } satisfies LoadedHostProjectDirectory
}

export async function loadProjectFromHostRoot(options: {
  host: DesktopHost
  projectRoot: ProjectRootToken
  directoryName: string
  entryFileNames?: string[]
  manifestPath?: string
  assetScope?: 'all' | 'active-board' | 'none'
}): Promise<LoadedHostProjectDirectory> {
  try {
    const lockContents = await readHostTextFileOptional(
      options.host,
      options.projectRoot,
      PROJECT_SAVE_LOCK_FILENAME,
    )
    if (lockContents !== null) {
      throw new ProjectLockedError(parseProjectLockMetadata(lockContents))
    }
    const manifestPath = await findHostProjectManifestPath({
      host: options.host,
      projectRoot: options.projectRoot,
      entryFileNames: options.entryFileNames,
      preferredFileName: options.manifestPath,
    })
    const manifest = await readHostProjectManifest(options.host, options.projectRoot, manifestPath)
    const transactionRaw = await readHostTextFileOptional(
      options.host,
      options.projectRoot,
      PROJECT_SAVE_TRANSACTION_FILENAME,
    )
    const transaction = transactionRaw === null ? null : parseProjectSaveTransaction(transactionRaw)
    const boardEntries: Array<{ path: string; document: StoredFlowDocument }> = []

    for (const board of manifest.boards) {
      const boardPath = normalizePath(board.path)

      if (!boardPath) {
        continue
      }

      boardEntries.push({
        path: boardPath,
        document: await readHostBoardDocumentFile(options.host, options.projectRoot, boardPath),
      })
    }

    // The base manifest does not yet list a newly added board. Its formal file
    // still participates in recovery classification if replacement already began.
    if (transaction) {
      const knownPaths = new Set(boardEntries.map(entry => normalizePath(entry.path)))
      for (const entry of transaction.boardEntries) {
        if (knownPaths.has(entry.targetPath)) continue
        const contents = await readHostTextFileOptional(options.host, options.projectRoot, entry.targetPath)
        if (contents !== null) {
          boardEntries.push({ path: entry.targetPath, document: parseBoardFileContent(entry.targetPath, contents) })
          knownPaths.add(entry.targetPath)
        }
      }
    }

    const boardByPath = new Map(boardEntries.map((entry) => [normalizePath(entry.path), entry.document]))
    const referencedBoards = manifest.boards.map((board) => boardByPath.get(normalizePath(board.path)))
    if (referencedBoards.some((board, index) => !board || board.id !== manifest.boards[index].id)) {
      throw new ProjectRecoveryRequiredError({
        status: 'manifest-ahead',
        action: 'fail-closed',
        reason: 'Manifest references one or more missing board files.',
      }, transaction)
    }
    const hasCommittedBoardRevisions = manifest.persistenceProtocol === 'transaction-v1'
      && manifest.boards.every((board) => Number.isSafeInteger(board.revision))
    const committedBoardRevisionsMatch = hasCommittedBoardRevisions
      ? manifest.boards.every((board, index) => referencedBoards[index]?.revision === board.revision)
      : undefined
    const recoveryBoardRevisions = transaction
      ? collectTransactionBoardRevisions({
          manifestRevision: manifest.revision, manifestBoards: manifest.boards,
          boardDocumentsByPath: boardByPath, transaction,
        })
      : referencedBoards.map((board) => board?.revision ?? 0)
    const decision = classifyProjectRecovery({
      manifestRevision: manifest.revision,
      boardRevisions: recoveryBoardRevisions,
      transaction,
      transactionMetadataPresent: transactionRaw !== null,
      allowLegacyBoardRevisions: manifest.persistenceProtocol !== 'transaction-v1',
      committedBoardRevisionsMatch,
    })
    if (decision.action === 'archive-metadata-and-load' || decision.action === 'cleanup-staging-and-load' || decision.action === 'load-and-cleanup') {
      await withProjectSaveLock(`host:${manifest.id}`, async () => {
        const currentManifest = await readHostProjectManifest(options.host, options.projectRoot, manifestPath)
        if (currentManifest.id !== manifest.id || currentManifest.revision !== manifest.revision) {
          throw new Error('Project changed during recovery classification; reopen the project.')
        }
        const currentMetadata = await readHostTextFileOptional(options.host, options.projectRoot, PROJECT_SAVE_TRANSACTION_FILENAME)
        if (currentMetadata === null) return
        if (currentMetadata !== transactionRaw) throw new Error('Recovery transaction changed; original metadata was retained.')
        if (decision.action === 'archive-metadata-and-load') {
          const archivePath = damagedTransactionArchivePath()
          assertNoHostFailure(
            await options.host.writeTextFileAtomic(options.projectRoot, archivePath, currentMetadata),
            'archive-damaged-transaction', archivePath,
          )
          if (await readHostTextFileOptional(options.host, options.projectRoot, archivePath) !== currentMetadata) {
            throw new Error('Damaged transaction evidence could not be verified; original metadata was retained.')
          }
        } else if (transaction) {
          await options.host.removePath(options.projectRoot, joinRelativePath(PROJECT_SAVE_STAGING_DIRECTORY, transaction.transactionId))
        }
        assertNoHostFailure(
          await options.host.removePath(options.projectRoot, PROJECT_SAVE_TRANSACTION_FILENAME),
          'remove-recovered-transaction', PROJECT_SAVE_TRANSACTION_FILENAME,
        )
      })
    } else if (decision.action === 'prompt-recovery' || decision.action === 'fail-closed') {
      throw new ProjectRecoveryRequiredError(decision, transaction)
    }
    if (hasCommittedBoardRevisions && !committedBoardRevisionsMatch) {
      throw new ProjectRecoveryRequiredError({
        status: 'manifest-ahead',
        action: 'fail-closed',
        reason: 'One or more board revisions do not match the committed manifest metadata.',
      }, transaction)
    }

    const loaded = buildSnapshotFromManifest(manifest, boardEntries)
    const activeBoardAssetIds = options.assetScope === 'none'
      ? { imageAssetIds: [], videoAssetIds: [] }
      : options.assetScope === 'all' ? {} : collectActiveBoardHostAssetIds(loaded.snapshot)
    const { imageAssets, videoAssets, binaryAssets = [] } = await readHostProjectAssets(
      options.host,
      options.projectRoot,
      activeBoardAssetIds,
      true,
    )

    return {
      ...loaded,
      snapshot: hydrateProjectBinaryAssetSources(loaded.snapshot, binaryAssets),
      binaryAssets,
      projectRoot: options.projectRoot,
      directoryName: options.directoryName,
      manifestPath,
      imageAssets,
      videoAssets,
    }
  } catch (error) {
    if (error instanceof ProjectRecoveryRequiredError || error instanceof ProjectLockedError) {
      throw error
    }
    const legacyEntry = await findLegacyProjectInHostRoot(options.host, options.projectRoot, options.entryFileNames)

    if (!legacyEntry) {
      throw error
    }

    await saveHostProjectSnapshot({
      host: options.host,
      projectRoot: options.projectRoot,
      directoryName: options.directoryName,
      projectId: legacyEntry.legacyProject.snapshot.id,
      projectTitle: legacyEntry.legacyProject.snapshot.title,
      lastBoardId: legacyEntry.legacyProject.snapshot.lastFlowId,
      folders: legacyEntry.legacyProject.snapshot.folders,
      boardSummaries: legacyEntry.legacyProject.snapshot.boards.map((board) => board.summary),
      documents: legacyEntry.legacyProject.snapshot.boards.map((board) => board.document),
      imageAssets: legacyEntry.legacyProject.imageAssets,
      videoAssets: legacyEntry.legacyProject.videoAssets,
    })

    if (options.host.runtime !== 'tauri') {
      await options.host.removePath(options.projectRoot, legacyEntry.fileName)
    }
    return loadProjectFromHostRoot(options)
  }
}

export async function recoverHostProjectSaveTransaction(options: {
  host: DesktopHost
  projectRoot: ProjectRootToken
  action: 'restore-base' | 'complete-target'
}) {
  const raw = await readHostTextFileOptional(options.host, options.projectRoot, PROJECT_SAVE_TRANSACTION_FILENAME)
  const initialTransaction = raw ? parseProjectSaveTransaction(raw) : null
  if (!initialTransaction) throw new Error('Project transaction metadata is invalid; automatic recovery is not safe.')
  const initialManifest = await readHostProjectManifest(options.host, options.projectRoot, initialTransaction.manifestTargetPath)
  return withProjectSaveLock(`host:${initialManifest.id}`, async () => {
    const rawTransaction = await readHostTextFileOptional(options.host, options.projectRoot, PROJECT_SAVE_TRANSACTION_FILENAME)
    const transaction = rawTransaction ? parseProjectSaveTransaction(rawTransaction) : null
    if (!transaction || rawTransaction !== raw) throw new Error('Recovery transaction changed; reopen the project before recovery.')
    const manifest = await readHostProjectManifest(options.host, options.projectRoot, transaction.manifestTargetPath)
    if (manifest.id !== initialManifest.id || manifest.revision !== transaction.baseRevision) {
      throw new Error('Project revision changed; reopen the project before attempting recovery.')
    }
    const currentDocuments = new Map<string, StoredFlowDocument>()
    for (const entry of transaction.boardEntries) {
      const contents = await readHostTextFileOptional(options.host, options.projectRoot, entry.targetPath)
      if (contents !== null) currentDocuments.set(entry.targetPath, parseBoardFileContent(entry.targetPath, contents))
    }
    collectTransactionBoardRevisions({
      manifestRevision: manifest.revision, manifestBoards: manifest.boards,
      boardDocumentsByPath: currentDocuments, transaction,
    })
    const restoreWrites: Array<{ path: string; contents: string }> = []
    const newPaths: string[] = []
    let targetManifestContents: string | undefined
    if (options.action === 'restore-base') {
      for (const entry of transaction.boardEntries) {
        const committed = manifest.boards.find(board => board.id === entry.boardId)
        if (!committed && !entry.existedAtBase) {
          if (currentDocuments.has(entry.targetPath)) newPaths.push(entry.targetPath)
          continue
        }
        if (!entry.existedAtBase || !entry.backupPath) {
          const current = currentDocuments.get(entry.targetPath)
          if (committed && current && (typeof committed.revision === 'number'
            ? current.revision === committed.revision
            : (current.revision ?? 0) <= transaction.baseRevision)) continue
          throw new Error(`Base backup missing for ${entry.boardId}`)
        }
        const contents = await readHostTextFileOptional(options.host, options.projectRoot, entry.backupPath)
        if (contents === null) throw new Error(`Base backup is unreadable for ${entry.boardId}`)
        const backup = parseBoardFileContent(entry.backupPath, contents)
        if (backup.id !== entry.boardId || (backup.revision ?? 0) > transaction.baseRevision
          || (typeof committed?.revision === 'number' && backup.revision !== committed.revision)) {
          throw new Error(`Base backup verification failed for ${entry.boardId}`)
        }
        restoreWrites.push({ path: entry.targetPath, contents })
      }
    } else {
      for (const entry of transaction.boardEntries) {
        if (currentDocuments.get(entry.targetPath)?.revision !== transaction.targetRevision) {
          throw new Error(`Target board verification failed for ${entry.boardId}`)
        }
      }
      const stagedContents = await readHostTextFileOptional(options.host, options.projectRoot, transaction.manifestStagedPath)
      const staged = stagedContents === null ? null : parseProjectManifestContent(stagedContents)
      if (!staged || staged.id !== manifest.id || staged.revision !== transaction.targetRevision
        || transaction.boardEntries.some(entry => !staged.boards.some(board =>
          board.id === entry.boardId && normalizePath(board.path) === entry.targetPath))) {
        throw new Error('Target manifest staging verification failed.')
      }
      targetManifestContents = stagedContents!
      for (const board of staged.boards) {
        const doc = currentDocuments.get(normalizePath(board.path))
          ?? await readHostBoardDocumentFile(options.host, options.projectRoot, board.path)
        if (doc.id !== board.id || (typeof board.revision === 'number' && doc.revision !== board.revision)) {
          throw new Error(`Target manifest board verification failed for ${board.id}`)
        }
      }
    }
    if (await readHostTextFileOptional(options.host, options.projectRoot, PROJECT_SAVE_TRANSACTION_FILENAME) !== rawTransaction) {
      throw new Error('Recovery transaction changed; no formal files were modified.')
    }
    for (const write of restoreWrites) {
      assertNoHostFailure(await options.host.writeTextFileAtomic(options.projectRoot, write.path, write.contents), 'restore-base-board', write.path)
    }
    for (const path of newPaths) {
      assertNoHostFailure(await options.host.removePath(options.projectRoot, path), 'remove-new-board', path)
    }
    if (targetManifestContents !== undefined) {
      assertNoHostFailure(
        await options.host.writeTextFileAtomic(options.projectRoot, transaction.manifestTargetPath, targetManifestContents),
        'complete-target-manifest', transaction.manifestTargetPath,
      )
    }
    assertNoHostFailure(
      await options.host.removePath(options.projectRoot, PROJECT_SAVE_TRANSACTION_FILENAME),
      'remove-recovered-transaction', PROJECT_SAVE_TRANSACTION_FILENAME,
    )
    await options.host.removePath(options.projectRoot, joinRelativePath(PROJECT_SAVE_STAGING_DIRECTORY, transaction.transactionId))
  })
}

export async function clearHostProjectLockAfterConfirmation(options: {
  host: DesktopHost
  projectRoot: ProjectRootToken
  expectedOwnerId: string
}) {
  const contents = await readHostTextFileOptional(
    options.host,
    options.projectRoot,
    PROJECT_SAVE_LOCK_FILENAME,
  )
  const metadata = contents ? parseProjectLockMetadata(contents) : null
  if (!metadata || metadata.ownerId !== options.expectedOwnerId) {
    throw new Error('Project lock changed or is invalid; refusing to remove it.')
  }
  assertNoHostFailure(
    await options.host.removePath(options.projectRoot, PROJECT_SAVE_LOCK_FILENAME),
    'clear-project-lock',
    PROJECT_SAVE_LOCK_FILENAME,
  )
}

export async function saveHostProjectSnapshot(options: {
  host: DesktopHost
  projectRoot: ProjectRootToken
  directoryName: string
  projectId: string
  projectTitle: string
  lastBoardId?: string
  folders: StoredFlowFolder[]
  boardSummaries: StoredFlowSummary[]
  documents: StoredFlowDocument[]
  imageAssets?: StoredImageAssetRecord[]
  videoAssets?: PortableVideoAssetRecord[]
}) {
  assertNoHostFailure(await options.host.createDirectory(options.projectRoot, WHITEBOARD_BOARDS_DIRECTORY), 'create-directory', WHITEBOARD_BOARDS_DIRECTORY)
  assertNoHostFailure(await options.host.createDirectory(options.projectRoot, WHITEBOARD_ASSETS_DIRECTORY), 'create-directory', WHITEBOARD_ASSETS_DIRECTORY)

  let previousManifest: WhiteboardProjectManifest | null = null
  let previousManifestPath: string | undefined

  try {
    previousManifestPath = await findHostProjectManifestPath({
      host: options.host,
      projectRoot: options.projectRoot,
      allowFallbackCreatePath: true,
    })
    previousManifest = await readHostProjectManifest(options.host, options.projectRoot, previousManifestPath)
  } catch {
    previousManifestPath = undefined
    previousManifest = null
  }

  const documentsById = new Map(options.documents.map((document) => [document.id, document]))
  const previousFoldersById = new Map(previousManifest?.folders.map((folder) => [folder.id, folder]) ?? [])
  const previousBoardsById = new Map(previousManifest?.boards.map((board) => [board.id, board]) ?? [])
  const usedFolderPaths = new Set<string>()

  const manifestFolders: WhiteboardProjectManifestFolder[] = options.folders.map((folder, index) => {
    const previousFolder = previousFoldersById.get(folder.id)
    const desiredPath = previousFolder && previousFolder.name === folder.name
      ? previousFolder.path
      : buildFolderPath(folder.name)
    const path = ensureUniqueFolderPath(desiredPath, usedFolderPaths)

    return {
      id: folder.id,
      name: folder.name,
      order: typeof folder.order === 'number' ? folder.order : index,
      path,
    }
  })
  const folderPathById = new Map(manifestFolders.map((folder) => [folder.id, folder.path]))
  const usedBoardPaths = new Set<string>()
  const manifestBoards: WhiteboardProjectManifestBoard[] = []
  const nextBoardPathsById = new Map<string, string>()
  const nextBoardWrites: Array<{ path: string; document: StoredFlowDocument }> = []

  for (const summary of options.boardSummaries) {
    const document = documentsById.get(summary.id)

    if (!document) {
      continue
    }

    const previousBoard = previousBoardsById.get(summary.id)
    const targetFolderPath = summary.folderId ? folderPathById.get(summary.folderId) : undefined
    const shouldKeepPreviousPath =
      previousBoard &&
      previousBoard.folderId === summary.folderId &&
      previousBoard.path &&
      previousBoard.path.startsWith(targetFolderPath ?? WHITEBOARD_BOARDS_DIRECTORY)
    const desiredBoardPath = shouldKeepPreviousPath
      ? previousBoard.path
      : buildBoardPath(document, targetFolderPath)
    const boardPath = ensureUniqueBoardPath(desiredBoardPath, usedBoardPaths)

    manifestBoards.push({
      id: summary.id,
      title: document.title,
      updatedAt: document.updatedAt,
      pinned: summary.pinned,
      order: summary.order,
      folderId: summary.folderId,
      canvasColor: document.canvasColor,
      path: boardPath,
      revision: document.revision ?? 0,
    })
    nextBoardPathsById.set(summary.id, boardPath)
    nextBoardWrites.push({
      path: boardPath,
      document,
    })
  }

  const timestamp = new Date().toISOString()
  const manifest = normalizeProjectManifest(
    {
      id: options.projectId,
      title: options.projectTitle,
      createdAt: previousManifest?.createdAt ?? timestamp,
      updatedAt: timestamp,
      lastBoardId: options.lastBoardId,
      lastBoardPath: options.lastBoardId ? nextBoardPathsById.get(options.lastBoardId) : undefined,
      folders: manifestFolders,
      boards: manifestBoards,
      revision: Math.max(0, ...manifestBoards.map((board) => board.revision ?? 0)),
    },
    {
      id: options.projectId,
      title: options.projectTitle,
      createdAt: previousManifest?.createdAt ?? timestamp,
      updatedAt: timestamp,
    },
  )

  await writeHostProjectAssets({
    host: options.host,
    projectRoot: options.projectRoot,
    imageAssets: options.imageAssets,
    videoAssets: options.videoAssets,
  })

  for (const { path, document } of nextBoardWrites) {
    await writeHostBoardDocumentFile(options.host, options.projectRoot, path, document)
  }

  const manifestPath = await writeHostProjectEntryFile({
    host: options.host,
    projectRoot: options.projectRoot,
    manifest,
    preferredFileName: previousManifestPath,
    shouldKeepPreferredFileName: previousManifest?.title === manifest.title,
  })

  for (const previousBoard of previousBoardsById.values()) {
    const nextPath = nextBoardPathsById.get(previousBoard.id)

    if (!nextPath || nextPath !== previousBoard.path) {
      await options.host.removePath(options.projectRoot, previousBoard.path)
    }
  }

  return {
    manifest,
    manifestPath,
    boardPathMap: Object.fromEntries(nextBoardPathsById),
  }
}
