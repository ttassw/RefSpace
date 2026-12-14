import { withProjectSaveLock } from './projectSaveLock'
import { mapMediaInBatches } from './mediaLoading'
import { collectDiagramImageAssetIds } from './diagramDocument'
import {
  isLegacyDemoFlowId,
  parseFlowProjectSnapshotInput,
  type StoredFlowDocument,
  type StoredFlowFolder,
  type StoredFlowProjectSnapshot,
  type StoredFlowSummary,
} from './flowStorage'
import {
  buildBoardFileName,
  deleteDirectoryIfExists,
  deleteFileIfExists,
  ensureDirectoryHandle,
  getPathSegments,
  joinRelativePath,
  parseBoardFileContent,
  readBoardDocumentFile,
  readTextFile,
  sanitizePathSegment,
  writeBoardDocumentFile,
  writeTextFile,
} from './boardFileStorage'
import {
  WHITEBOARD_ASSET_INDEX_FILENAME,
  WHITEBOARD_ASSETS_DIRECTORY,
  WHITEBOARD_BOARDS_DIRECTORY,
  WHITEBOARD_LEGACY_PROJECT_MANIFEST_FILENAME,
  WHITEBOARD_IMAGE_ASSET_BUNDLE_FILENAME,
  WHITEBOARD_IMAGE_ASSETS_DIRECTORY,
  WHITEBOARD_FILE_ASSETS_DIRECTORY,
  WHITEBOARD_PROJECT_ENTRY_EXTENSION,
  WHITEBOARD_PROJECT_MANIFEST_FILENAME,
  WHITEBOARD_VIDEO_ASSET_BUNDLE_FILENAME,
  WHITEBOARD_VIDEO_ASSETS_DIRECTORY,
  createEmptyProjectManifest,
  normalizeProjectManifest,
  parseProjectManifestContent,
  readProjectManifestFromHandle,
  serializeProjectManifest,
  type WhiteboardProjectManifest,
  type WhiteboardProjectManifestBoard,
  type WhiteboardProjectManifestFolder,
} from './projectManifestStorage'
import type { ImageAssetVariant, StoredImageAssetRecord } from './imageAssetStorage'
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

type DirectoryHandleWithEntries = FileSystemDirectoryHandle & {
  entries(): AsyncIterableIterator<[string, FileSystemHandle]>
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>
}

const LEGACY_PROJECT_FILE_EXTENSION = '.roleflow-project.json'
const LEGACY_PROJECT_FORMAT = 'role-flow-project-v1'
const ASSET_INDEX_FORMAT = 'whiteboard-assets-v1'
const LEGACY_DIRECTORY_FLOW_DISABLED_ERROR = 'LEGACY_MIGRATION_DISABLED_IN_WEB_MODE'

function isWebMode() {
  return typeof window !== 'undefined' && typeof document !== 'undefined'
}

function guardLegacyDirectoryFlow() {
  if (isWebMode()) {
    throw new Error(LEGACY_DIRECTORY_FLOW_DISABLED_ERROR)
  }
}

type ProjectAssetIndexImage = Omit<StoredImageAssetRecord, 'variants'> & {
  variants: StoredImageAssetRecord['variants']
}

type ProjectAssetIndexVideo = Omit<PortableVideoAssetRecord, 'dataUrl' | 'posterSrc'> & {
  dataPath: string
  posterPath?: string
}

export type PortableProjectBinaryAssetRecord = {
  id: string
  kind: 'audio' | 'file'
  mimeType: string
  fileName: string
  createdAt: string
  updatedAt: string
  dataUrl: string
  relativePath?: string
}

type ProjectAssetIndexFile = Omit<PortableProjectBinaryAssetRecord, 'dataUrl' | 'relativePath'> & {
  relativePath: string
}

type ProjectAssetIndex = {
  format: typeof ASSET_INDEX_FORMAT
  images: ProjectAssetIndexImage[]
  videos: ProjectAssetIndexVideo[]
  files?: ProjectAssetIndexFile[]
}

type ProjectDirectorySavePerformanceLogger = {
  mark(stage: string, details?: Record<string, unknown>): void
  skip(stage: string, details?: Record<string, unknown>): void
  measure<T>(stage: string, operation: () => Promise<T>, details?: Record<string, unknown>): Promise<T>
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

export type LoadedProjectDirectory = {
  manifest: WhiteboardProjectManifest
  snapshot: StoredFlowProjectSnapshot
  manifestHandle: FileSystemFileHandle
  imageAssets: StoredImageAssetRecord[]
  videoAssets: PortableVideoAssetRecord[]
  binaryAssets?: PortableProjectBinaryAssetRecord[]
  boardPathMap: Record<string, string>
}

type LegacyProjectFile = {
  format: typeof LEGACY_PROJECT_FORMAT
  project: StoredFlowProjectSnapshot
  assets?: StoredImageAssetRecord[]
  videoAssets?: PortableVideoAssetRecord[]
}

export type ParsedLegacyProject = {
  snapshot: StoredFlowProjectSnapshot
  imageAssets: StoredImageAssetRecord[]
  videoAssets: PortableVideoAssetRecord[]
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

async function readOptionalJsonFile<T>(rootHandle: FileSystemDirectoryHandle, relativePath: string) {
  try {
    const segments = getPathSegments(relativePath)
    const fileName = segments.at(-1)

    if (!fileName) {
      return null
    }

    let currentHandle = rootHandle
    for (const segment of segments.slice(0, -1)) {
      currentHandle = await currentHandle.getDirectoryHandle(segment)
    }

    const fileHandle = await currentHandle.getFileHandle(fileName)
    const file = await fileHandle.getFile()
    return JSON.parse(await file.text()) as T
  } catch {
    return null
  }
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

function getMimeTypeFromPath(filePath: string, fallback = 'image/jpeg') {
  const extension = filePath.split('.').pop()?.toLowerCase()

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
    case 'bmp':
      return 'image/bmp'
    case 'avif':
      return 'image/avif'
    case 'svg':
      return 'image/svg+xml'
    default:
      return fallback
  }
}

function normalizeDataUrlMimeType(dataUrl: string, mimeType: string) {
  return dataUrl.replace(/^data:[^;,]+;/i, `data:${mimeType};`)
}

function dataUrlToBlob(dataUrl: string) {
  const [meta, content] = dataUrl.split(',')

  if (!meta || !content) {
    throw new Error('资产数据无效')
  }

  const mimeTypeMatch = /^data:([^;]+);base64$/i.exec(meta)
  const mimeType = mimeTypeMatch?.[1] ?? 'application/octet-stream'
  const binary = window.atob(content)
  const bytes = new Uint8Array(binary.length)

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }

  return new Blob([bytes], { type: mimeType })
}

function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()

    reader.onerror = () => reject(reader.error ?? new Error('读取资产失败'))
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
        return
      }

      reject(new Error('资产读取结果无效'))
    }

    reader.readAsDataURL(blob)
  })
}

function readImageNaturalSize(imageSrc: string) {
  return new Promise<{ naturalWidth: number; naturalHeight: number }>((resolve) => {
    if (typeof Image === 'undefined') {
      resolve({ naturalWidth: 1600, naturalHeight: 900 })
      return
    }

    const image = new Image()

    image.onload = () => {
      resolve({
        naturalWidth: image.naturalWidth || 1600,
        naturalHeight: image.naturalHeight || 900,
      })
    }
    image.onerror = () => {
      resolve({ naturalWidth: 1600, naturalHeight: 900 })
    }
    image.src = imageSrc
  })
}

async function writeBlobFile(
  rootHandle: FileSystemDirectoryHandle,
  relativeFilePath: string,
  blob: Blob,
) {
  const segments = getPathSegments(relativeFilePath)
  const fileName = segments.at(-1)

  if (!fileName) {
    throw new Error('资产路径无效')
  }

  const directoryHandle = await ensureDirectoryHandle(rootHandle, joinRelativePath(...segments.slice(0, -1)))
  try {
    const existingHandle = await directoryHandle.getFileHandle(fileName)
    const existingFile = await existingHandle.getFile()
    if (existingFile.size === blob.size && (!existingFile.type || existingFile.type === blob.type)) {
      return { written: false, bytesWritten: 0 }
    }
    throw new Error(`Asset id collision at ${relativeFilePath}; existing immutable file differs.`)
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'NotFoundError')) {
      throw error
    }
  }

  const fileHandle = await directoryHandle.getFileHandle(fileName, { create: true })
  const writable = await fileHandle.createWritable()
  await writable.write(blob)
  await writable.close()
  return { written: true, bytesWritten: blob.size }
}

async function verifyExistingBlobFile(
  rootHandle: FileSystemDirectoryHandle,
  relativeFilePath: string,
  blob: Blob,
) {
  const segments = getPathSegments(relativeFilePath)
  const fileName = segments.at(-1)
  if (!fileName) {
    throw new Error('资产路径无效')
  }
  let directoryHandle = rootHandle
  for (const segment of segments.slice(0, -1)) {
    directoryHandle = await directoryHandle.getDirectoryHandle(segment)
  }
  const fileHandle = await directoryHandle.getFileHandle(fileName)
  const file = await fileHandle.getFile()
  if (file.size !== blob.size || (file.type && file.type !== blob.type)) {
    throw new Error(`Asset id collision at ${relativeFilePath}; existing immutable file differs.`)
  }
}

async function readFileAsDataUrl(rootHandle: FileSystemDirectoryHandle, relativeFilePath: string) {
  const segments = getPathSegments(relativeFilePath)
  const fileName = segments.at(-1)

  if (!fileName) {
    throw new Error('资产路径无效')
  }

  let directoryHandle = rootHandle
  for (const segment of segments.slice(0, -1)) {
    directoryHandle = await directoryHandle.getDirectoryHandle(segment)
  }

  const fileHandle = await directoryHandle.getFileHandle(fileName)
  const file = await fileHandle.getFile()
  return blobToDataUrl(file)
}

async function getOptionalDirectoryHandle(directoryHandle: FileSystemDirectoryHandle, name: string) {
  try {
    return await directoryHandle.getDirectoryHandle(name)
  } catch {
    return null
  }
}

function getVariantNameFromFileName(fileName: string): ImageAssetVariant | null {
  const baseName = fileName.split('.')[0]?.toLowerCase()

  if (baseName === 'thumb' || baseName === 'medium' || baseName === 'full') {
    return baseName
  }

  return null
}

async function readImageAssetDirectory(
  rootHandle: FileSystemDirectoryHandle,
  assetDirectoryHandle: FileSystemDirectoryHandle,
  assetId: string,
): Promise<StoredImageAssetRecord | null> {
  const variantPaths = {} as Record<ImageAssetVariant, string>

  for await (const [entryName, handle] of (assetDirectoryHandle as DirectoryHandleWithEntries).entries()) {
    if (handle.kind !== 'file') {
      continue
    }

    const variant = getVariantNameFromFileName(entryName)

    if (!variant) {
      continue
    }

    variantPaths[variant] = joinRelativePath(
      WHITEBOARD_ASSETS_DIRECTORY,
      WHITEBOARD_IMAGE_ASSETS_DIRECTORY,
      assetId,
      entryName,
    )
  }

  if (!variantPaths.full && !variantPaths.medium && !variantPaths.thumb) {
    return null
  }

  const fullPath = variantPaths.full ?? variantPaths.medium ?? variantPaths.thumb
  const mimeType = getMimeTypeFromPath(fullPath)
  const fullDataUrl = normalizeDataUrlMimeType(await readFileAsDataUrl(rootHandle, fullPath), mimeType)
  const { naturalWidth, naturalHeight } = await readImageNaturalSize(fullDataUrl)
  const timestamp = new Date().toISOString()
  const variants = {} as StoredImageAssetRecord['variants']

  for (const variant of ['thumb', 'medium', 'full'] as const) {
    const variantPath = variantPaths[variant] ?? fullPath
    variants[variant] = normalizeDataUrlMimeType(
      await readFileAsDataUrl(rootHandle, variantPath),
      getMimeTypeFromPath(variantPath, mimeType),
    )
  }

  return {
    id: assetId,
    schemaVersion: 7,
    mimeType,
    naturalWidth,
    naturalHeight,
    createdAt: timestamp,
    updatedAt: timestamp,
    variants,
  }
}

async function readImageAssetsFromDirectories(
  directoryHandle: FileSystemDirectoryHandle,
  existingAssetIds = new Set<string>(),
  requestedAssetIds?: ReadonlySet<string>,
) {
  if (requestedAssetIds?.size === 0) return [] as StoredImageAssetRecord[]
  const assetsDirectoryHandle = await getOptionalDirectoryHandle(directoryHandle, WHITEBOARD_ASSETS_DIRECTORY)
  const imageAssetsDirectoryHandle = assetsDirectoryHandle
    ? await getOptionalDirectoryHandle(assetsDirectoryHandle, WHITEBOARD_IMAGE_ASSETS_DIRECTORY)
    : null

  if (!imageAssetsDirectoryHandle) {
    return [] as StoredImageAssetRecord[]
  }

  const imageAssets: StoredImageAssetRecord[] = []

  for await (const [entryName, handle] of (imageAssetsDirectoryHandle as DirectoryHandleWithEntries).entries()) {
    if (handle.kind !== 'directory' || existingAssetIds.has(entryName) || (requestedAssetIds && !requestedAssetIds.has(entryName))) {
      continue
    }

    const asset = await readImageAssetDirectory(directoryHandle, handle as FileSystemDirectoryHandle, entryName)

    if (asset) {
      imageAssets.push(asset)
    }
  }

  return imageAssets
}

function isProjectAssetIndex(input: unknown): input is ProjectAssetIndex {
  return !!input &&
    typeof input === 'object' &&
    (input as ProjectAssetIndex).format === ASSET_INDEX_FORMAT &&
    Array.isArray((input as ProjectAssetIndex).images) &&
    Array.isArray((input as ProjectAssetIndex).videos)
}

export async function writeProjectAssets(options: {
  directoryHandle: FileSystemDirectoryHandle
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
  const binaryAssets = options.binaryAssets ?? []
  const perfLogger = options.perfLogger
  const imagesDirectory = joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_IMAGE_ASSETS_DIRECTORY)
  const videosDirectory = joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_VIDEO_ASSETS_DIRECTORY)
  const imageVariantCount = imageAssets.reduce((count, asset) => count + Object.keys(asset.variants).length, 0)
  const previousAssetIndex = options.mode === 'merge'
    ? await readOptionalJsonFile<ProjectAssetIndex>(
        options.directoryHandle,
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
  const filesById = new Map<string, ProjectAssetIndexFile>(
    shouldMergeIndex ? (previousAssetIndex.files ?? []).map((asset) => [asset.id, asset]) : [],
  )
  let skippedImageCount = 0
  let skippedVideoCount = 0
  let writtenImageCount = 0
  let writtenVideoCount = 0
  let skippedBinaryCount = 0
  let writtenBinaryCount = 0
  let bytesWritten = 0
  let indexChanged = options.mode !== 'merge'

  await ensureDirectoryHandle(options.directoryHandle, imagesDirectory)
  await ensureDirectoryHandle(options.directoryHandle, videosDirectory)
  await ensureDirectoryHandle(options.directoryHandle, joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_FILE_ASSETS_DIRECTORY))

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
            return verifyExistingBlobFile(options.directoryHandle, previousPath, dataUrlToBlob(dataUrl))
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
              const writeResult = await writeBlobFile(options.directoryHandle, variantPath, dataUrlToBlob(dataUrl))
              bytesWritten += writeResult.bytesWritten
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
          await verifyExistingBlobFile(options.directoryHandle, previousAsset.dataPath, dataUrlToBlob(asset.dataUrl))
          if (asset.posterSrc) {
            if (!previousAsset.posterPath) {
              throw new Error(`Video asset index is missing poster path: ${asset.id}`)
            }
            await verifyExistingBlobFile(options.directoryHandle, previousAsset.posterPath, dataUrlToBlob(asset.posterSrc))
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

        const videoWriteResult = await writeBlobFile(options.directoryHandle, dataPath, dataUrlToBlob(asset.dataUrl))
        bytesWritten += videoWriteResult.bytesWritten

        if (asset.posterSrc && posterPath) {
          const posterWriteResult = await writeBlobFile(options.directoryHandle, posterPath, dataUrlToBlob(asset.posterSrc))
          bytesWritten += posterWriteResult.bytesWritten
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

  await measureProjectDirectorySaveStage(
    perfLogger,
    'write-binary-assets',
    async () => {
      for (const asset of binaryAssets) {
        const previousAsset = filesById.get(asset.id)
        const extension = getExtensionFromMimeType(asset.mimeType, asset.kind === 'audio' ? 'bin' : 'dat')
        const relativePath = asset.relativePath || joinRelativePath(
          WHITEBOARD_ASSETS_DIRECTORY,
          WHITEBOARD_FILE_ASSETS_DIRECTORY,
          `${sanitizePathSegment(asset.id)}.${extension}`,
        )
        if (options.mode === 'merge' && previousAsset) {
          if (
            previousAsset.kind !== asset.kind
            || previousAsset.mimeType !== asset.mimeType
            || previousAsset.relativePath !== relativePath
          ) {
            throw new Error(`Binary asset id collision: ${asset.id}`)
          }
          await verifyExistingBlobFile(options.directoryHandle, previousAsset.relativePath, dataUrlToBlob(asset.dataUrl))
          skippedBinaryCount += 1
          continue
        }
        const writeResult = await writeBlobFile(options.directoryHandle, relativePath, dataUrlToBlob(asset.dataUrl))
        bytesWritten += writeResult.bytesWritten
        filesById.set(asset.id, {
          id: asset.id,
          kind: asset.kind,
          mimeType: asset.mimeType,
          fileName: asset.fileName,
          createdAt: asset.createdAt,
          updatedAt: asset.updatedAt,
          relativePath,
        })
        writtenBinaryCount += 1
        indexChanged = true
      }
    },
    { binaryCount: binaryAssets.length, skippedCount: skippedBinaryCount },
  )

  const assetIndex: ProjectAssetIndex = {
    format: ASSET_INDEX_FORMAT,
    images: Array.from(imagesById.values()),
    videos: Array.from(videosById.values()),
    files: Array.from(filesById.values()),
  }

  if (indexChanged) {
    const serializedIndex = JSON.stringify(assetIndex, null, 2)
    await measureProjectDirectorySaveStage(
      perfLogger,
      'write-assets-index',
      async () =>
        writeTextFile(
          options.directoryHandle,
          joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_ASSET_INDEX_FILENAME),
          serializedIndex,
        ),
      {
        imageCount: assetIndex.images.length,
        videoCount: assetIndex.videos.length,
        binaryCount: assetIndex.files?.length ?? 0,
      },
    )
    bytesWritten += new TextEncoder().encode(serializedIndex).byteLength
  } else {
    perfLogger?.skip('write-assets-index', {
      reason: 'asset-index-unchanged',
      imageCount: assetIndex.images.length,
      videoCount: assetIndex.videos.length,
      binaryCount: assetIndex.files?.length ?? 0,
    })
  }

  const summary = {
    stagedAssetCount: imageAssets.length + videoAssets.length + binaryAssets.length,
    writtenAssetCount: writtenImageCount + writtenVideoCount + writtenBinaryCount,
    skippedExistingAssetCount: skippedImageCount + skippedVideoCount + skippedBinaryCount,
    bytesWritten,
  }
  perfLogger?.mark('asset-write-summary', summary)
  return summary
}

async function readBinaryAssets(directoryHandle: FileSystemDirectoryHandle, files: ProjectAssetIndexFile[]) {
  return mapMediaInBatches(files, async (asset) => ({
    id: asset.id, kind: asset.kind, mimeType: asset.mimeType, fileName: asset.fileName,
    createdAt: asset.createdAt, updatedAt: asset.updatedAt, relativePath: asset.relativePath,
    dataUrl: normalizeDataUrlMimeType(await readFileAsDataUrl(directoryHandle, asset.relativePath), asset.mimeType),
  }))
}

export async function readProjectBinaryAssetsFromDirectory(directoryHandle: FileSystemDirectoryHandle): Promise<PortableProjectBinaryAssetRecord[] | null> {
  const assetIndex = await readOptionalJsonFile<ProjectAssetIndex>(directoryHandle, joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_ASSET_INDEX_FILENAME))
  if (!isProjectAssetIndex(assetIndex)) return null
  return readBinaryAssets(directoryHandle, assetIndex.files ?? [])
}

export async function readProjectAssetIdsFromDirectory(directoryHandle: FileSystemDirectoryHandle): Promise<{ imageIds: string[]; videoIds: string[] } | null> {
  const assetIndex = await readOptionalJsonFile<ProjectAssetIndex>(
    directoryHandle,
    joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_ASSET_INDEX_FILENAME),
  )
  if (!isProjectAssetIndex(assetIndex)) return null
  return {
    imageIds: assetIndex.images.map((asset) => asset.id),
    videoIds: assetIndex.videos.map((asset) => asset.id),
  }
}

export type ProjectMediaSelection = { imageAssetIds: readonly string[]; videoAssetIds: readonly string[] }

export async function loadProjectAssetsById(directoryHandle: FileSystemDirectoryHandle, selection: ProjectMediaSelection) {
  return readProjectAssets(directoryHandle, selection, false)
}

async function readProjectAssets(directoryHandle: FileSystemDirectoryHandle, selection?: ProjectMediaSelection, includeBinary = true) {
  const imageIds = selection ? new Set(selection.imageAssetIds) : undefined
  const videoIds = selection ? new Set(selection.videoAssetIds) : undefined
  const assetIndex = await readOptionalJsonFile<ProjectAssetIndex>(directoryHandle, joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_ASSET_INDEX_FILENAME))
  if (!isProjectAssetIndex(assetIndex)) {
    // Legacy bundles cannot be read partially; preserve their compatibility.
    const imageBundle = imageIds?.size === 0 ? [] : await readOptionalJsonFile<StoredImageAssetRecord[]>(directoryHandle, joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_IMAGE_ASSET_BUNDLE_FILENAME))
    const videoBundle = videoIds?.size === 0 ? [] : await readOptionalJsonFile<PortableVideoAssetRecord[]>(directoryHandle, joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_VIDEO_ASSET_BUNDLE_FILENAME))
    const imageAssets = (Array.isArray(imageBundle) ? imageBundle : []).filter(asset => !imageIds || imageIds.has(asset.id))
    return {
      imageAssets: [...imageAssets, ...await readImageAssetsFromDirectories(directoryHandle, new Set(imageAssets.map(asset => asset.id)), imageIds)],
      videoAssets: (Array.isArray(videoBundle) ? videoBundle : []).filter(asset => !videoIds || videoIds.has(asset.id)),
      binaryAssets: [],
    }
  }
  const imageAssets = await mapMediaInBatches(assetIndex.images.filter(asset => !imageIds || imageIds.has(asset.id)), async (asset) => {
    const variants: Partial<StoredImageAssetRecord['variants']> = {}
    for (const [variant, path] of Object.entries(asset.variants)) {
      variants[variant as ImageAssetVariant] = await readFileAsDataUrl(directoryHandle, path)
    }
    return { ...asset, variants: variants as StoredImageAssetRecord['variants'] }
  })
  const videoAssets = await mapMediaInBatches(assetIndex.videos.filter(asset => !videoIds || videoIds.has(asset.id)), async (asset) => ({
    id: asset.id, mimeType: asset.mimeType, naturalWidth: asset.naturalWidth, naturalHeight: asset.naturalHeight,
    duration: asset.duration, createdAt: asset.createdAt, updatedAt: asset.updatedAt,
    posterSrc: asset.posterPath ? await readFileAsDataUrl(directoryHandle, asset.posterPath) : '',
    dataUrl: await readFileAsDataUrl(directoryHandle, asset.dataPath),
  }))
  return {
    imageAssets: [...imageAssets, ...await readImageAssetsFromDirectories(directoryHandle, new Set(assetIndex.images.map(asset => asset.id)), imageIds)],
    videoAssets,
    // Binary placeholders also supply sources to inactive boards; keep these complete.
    binaryAssets: includeBinary ? await readBinaryAssets(directoryHandle, assetIndex.files ?? []) : [],
  }
}

async function scanBoardDirectory(
  rootHandle: FileSystemDirectoryHandle,
  directoryHandle: FileSystemDirectoryHandle,
  relativeDirectoryPath: string,
  collector: Array<{ path: string; document: StoredFlowDocument }>,
) {
  for await (const [entryName, handle] of (directoryHandle as DirectoryHandleWithEntries).entries()) {
    const entryPath = joinRelativePath(relativeDirectoryPath, entryName)

    if (handle.kind === 'directory') {
      await scanBoardDirectory(rootHandle, handle as FileSystemDirectoryHandle, entryPath, collector)
      continue
    }

    if (!entryName.toLowerCase().endsWith('.board.json')) {
      continue
    }

    const fileHandle = handle as FileSystemFileHandle
    const file = await fileHandle.getFile()
    const document = await readBoardDocumentFile(rootHandle, entryPath)
    const fallbackUpdatedAt = new Date(file.lastModified).toISOString()
    collector.push({
      path: entryPath,
      document: {
        ...document,
        updatedAt:
          typeof document.updatedAt === 'string' && document.updatedAt.trim().length > 0
            ? document.updatedAt
            : fallbackUpdatedAt,
      },
    })
  }
}

// LEGACY ONLY - DO NOT USE IN WEB DIRECTORY FLOW
async function clearManagedProjectDirectory(rootHandle: FileSystemDirectoryHandle) {
  guardLegacyDirectoryFlow()

  const removableEntries = [
    WHITEBOARD_LEGACY_PROJECT_MANIFEST_FILENAME,
    WHITEBOARD_BOARDS_DIRECTORY,
    WHITEBOARD_ASSETS_DIRECTORY,
  ]

  const directoryHandle = rootHandle as DirectoryHandleWithEntries

  for (const entryName of removableEntries) {
    try {
      await directoryHandle.removeEntry(entryName, { recursive: true })
    } catch {
      // Ignore missing entries when resetting a project directory.
    }
  }

  for await (const [entryName, handle] of directoryHandle.entries()) {
    if (handle.kind !== 'file' || !entryName.toLowerCase().endsWith(WHITEBOARD_PROJECT_ENTRY_EXTENSION)) {
      continue
    }

    await deleteFileIfExists(rootHandle, entryName)
  }
}

function resolveFolderIdFromPath(
  manifest: WhiteboardProjectManifest,
  boardPath: string,
) {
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

function ensureUniqueFolderPath(
  desiredPath: string,
  usedPaths: Set<string>,
) {
  let nextPath = desiredPath
  let suffix = 2

  while (usedPaths.has(nextPath)) {
    nextPath = `${desiredPath}-${suffix}`
    suffix += 1
  }

  usedPaths.add(nextPath)
  return nextPath
}

function ensureUniqueBoardPath(
  desiredPath: string,
  usedPaths: Set<string>,
) {
  let nextPath = desiredPath
  let suffix = 2

  while (usedPaths.has(nextPath)) {
    nextPath = desiredPath.replace(/\.board\.json$/i, `-${suffix}.board.json`)
    suffix += 1
  }

  usedPaths.add(nextPath)
  return nextPath
}

export function parseLegacyProjectFile(input: unknown): ParsedLegacyProject | null {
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

async function findLegacyProjectFileInDirectory(directoryHandle: FileSystemDirectoryHandle) {
  const legacyFiles: string[] = []

  for await (const [entryName, handle] of (directoryHandle as DirectoryHandleWithEntries).entries()) {
    if (handle.kind !== 'file' || !entryName.toLowerCase().endsWith(LEGACY_PROJECT_FILE_EXTENSION)) {
      continue
    }

    legacyFiles.push(entryName)
  }

  legacyFiles.sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'))

  for (const fileName of legacyFiles) {
    try {
      const fileHandle = await directoryHandle.getFileHandle(fileName)
      const file = await fileHandle.getFile()
      const legacyProject = parseLegacyProjectFile(JSON.parse(await file.text()))

      if (legacyProject) {
        return {
          fileName,
          legacyProject,
        }
      }
    } catch {
      // Ignore invalid legacy files and continue scanning.
    }
  }

  return null
}

void findLegacyProjectFileInDirectory

function buildFolderPath(name: string) {
  return joinRelativePath(WHITEBOARD_BOARDS_DIRECTORY, sanitizePathSegment(name))
}

function buildBoardPath(document: StoredFlowDocument, folderPath?: string) {
  return joinRelativePath(folderPath ?? WHITEBOARD_BOARDS_DIRECTORY, buildBoardFileName(document))
}

function buildProjectEntryFileName(projectTitle: string) {
  return `${sanitizePathSegment(projectTitle || 'flow-whiteboard')}${WHITEBOARD_PROJECT_ENTRY_EXTENSION}`
}

async function writeProjectEntryFile(options: {
  directoryHandle: FileSystemDirectoryHandle
  manifest: WhiteboardProjectManifest
  preferredFileName?: string
  shouldKeepPreferredFileName?: boolean
}) {
  const preferredFileName =
    options.shouldKeepPreferredFileName && options.preferredFileName?.endsWith(WHITEBOARD_PROJECT_ENTRY_EXTENSION)
      ? options.preferredFileName
      : buildProjectEntryFileName(options.manifest.title)
  const entryFileNames = Array.from(new Set([
    preferredFileName,
    WHITEBOARD_PROJECT_MANIFEST_FILENAME,
  ]))

  let lastError: unknown

  for (const fileName of entryFileNames) {
    try {
      const manifestHandle = await writeTextFile(
        options.directoryHandle,
        fileName,
        serializeProjectManifest(options.manifest),
      )

      if (
        options.preferredFileName &&
        options.preferredFileName !== fileName &&
        options.preferredFileName.endsWith(WHITEBOARD_PROJECT_ENTRY_EXTENSION)
      ) {
        await deleteFileIfExists(options.directoryHandle, options.preferredFileName)
      }

      return manifestHandle
    } catch (error) {
      lastError = error
    }
  }

  const errorMessage = lastError instanceof Error ? lastError.message : '未知错误'
  throw new Error(`项目入口文件写入失败：${errorMessage}`)
}

async function findProjectManifestHandle(directoryHandle: FileSystemDirectoryHandle) {
  const projectEntryFiles: string[] = []

  for await (const [entryName, handle] of (directoryHandle as DirectoryHandleWithEntries).entries()) {
    if (handle.kind === 'file' && entryName.toLowerCase().endsWith(WHITEBOARD_PROJECT_ENTRY_EXTENSION)) {
      projectEntryFiles.push(entryName)
    }
  }

  projectEntryFiles.sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'))

  for (const fileName of projectEntryFiles) {
    try {
      const fileHandle = await directoryHandle.getFileHandle(fileName)
      await readProjectManifestFromHandle(fileHandle)
      return fileHandle
    } catch {
      // Keep looking for another project entry file or the legacy hidden manifest.
    }
  }

  try {
    return await directoryHandle.getFileHandle(WHITEBOARD_LEGACY_PROJECT_MANIFEST_FILENAME)
  } catch {
    return directoryHandle.getFileHandle(WHITEBOARD_PROJECT_MANIFEST_FILENAME)
  }
}

function buildSnapshotFromManifest(
  manifest: WhiteboardProjectManifest,
  boardEntries: Array<{ path: string; document: StoredFlowDocument }>,
): LoadedProjectDirectory {
  const boardEntriesById = new Map<string, { path: string; document: StoredFlowDocument }>(
    boardEntries.map((entry) => [entry.document.id, entry]),
  )
  const boardEntriesByPath = new Map<string, { path: string; document: StoredFlowDocument }>(
    boardEntries.map((entry) => [entry.path, entry]),
  )

  const runtimeBoards: Array<{ summary: StoredFlowSummary; document: StoredFlowDocument }> = []
  const boardPathMap: Record<string, string> = {}

  for (const manifestBoard of manifest.boards) {
    if (isLegacyDemoFlowId(manifestBoard.id)) {
      continue
    }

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

  const sortedBoards = sortBoardsForRuntime(runtimeBoards)
  const snapshot: StoredFlowProjectSnapshot = {
    id: manifest.id,
    title: manifest.title,
    updatedAt: manifest.updatedAt,
    lastFlowId: manifest.lastBoardId && !isLegacyDemoFlowId(manifest.lastBoardId)
      ? manifest.lastBoardId
      : sortedBoards[0]?.document.id,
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
    manifestHandle: null as unknown as FileSystemFileHandle,
    imageAssets: [],
    videoAssets: [],
    boardPathMap,
  }
}

// LEGACY ONLY - DO NOT USE IN WEB DIRECTORY FLOW
export async function initializeProjectDirectory(options: {
  directoryHandle: FileSystemDirectoryHandle
  projectId: string
  projectTitle: string
  initialDocument: StoredFlowDocument
}) {
  guardLegacyDirectoryFlow()

  await clearManagedProjectDirectory(options.directoryHandle)
  await ensureDirectoryHandle(options.directoryHandle, WHITEBOARD_BOARDS_DIRECTORY)
  await ensureDirectoryHandle(options.directoryHandle, WHITEBOARD_ASSETS_DIRECTORY)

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

  const manifestHandle = await writeProjectEntryFile({
    directoryHandle: options.directoryHandle,
    manifest,
  })
  await writeBoardDocumentFile(options.directoryHandle, initialBoardPath, options.initialDocument)

  const loaded = buildSnapshotFromManifest(manifest, [{ path: initialBoardPath, document: options.initialDocument }])
  return {
    ...loaded,
    manifestHandle,
    imageAssets: [],
    videoAssets: [],
  }
}

// LEGACY ONLY - DO NOT USE IN WEB DIRECTORY FLOW
export async function migrateLegacyProjectToDirectory(options: {
  directoryHandle: FileSystemDirectoryHandle
  legacyProject: ParsedLegacyProject
  legacyFileName?: string
}) {
  guardLegacyDirectoryFlow()

  await clearManagedProjectDirectory(options.directoryHandle)
  await ensureDirectoryHandle(options.directoryHandle, WHITEBOARD_BOARDS_DIRECTORY)
  await ensureDirectoryHandle(options.directoryHandle, WHITEBOARD_ASSETS_DIRECTORY)

  await saveProjectToDirectory({
    directoryHandle: options.directoryHandle,
    projectId: options.legacyProject.snapshot.id,
    projectTitle: options.legacyProject.snapshot.title,
    lastBoardId: options.legacyProject.snapshot.lastFlowId,
    folders: options.legacyProject.snapshot.folders,
    boardSummaries: options.legacyProject.snapshot.boards.map((board) => board.summary),
    documents: options.legacyProject.snapshot.boards.map((board) => board.document),
    imageAssets: options.legacyProject.imageAssets,
    videoAssets: options.legacyProject.videoAssets,
  })

  if (options.legacyFileName) {
    await deleteFileIfExists(options.directoryHandle, options.legacyFileName)
  }

  return loadProjectFromDirectory(options.directoryHandle)
}

export async function loadProjectFromDirectory(
  directoryHandle: FileSystemDirectoryHandle,
  options: { manifestHandle?: FileSystemFileHandle; assetScope?: 'all' | 'active-board' | 'none'; preferredFlowId?: string } = {},
): Promise<LoadedProjectDirectory> {
  try {
    const lockContents = await readTextFile(directoryHandle, PROJECT_SAVE_LOCK_FILENAME)
    throw new ProjectLockedError(parseProjectLockMetadata(lockContents))
  } catch (error) {
    if (error instanceof ProjectLockedError) throw error
  }
  const manifestHandle = options.manifestHandle ?? await findProjectManifestHandle(directoryHandle)
  const manifest = await readProjectManifestFromHandle(manifestHandle)
  let transactionRaw: string | null = null
  try {
    transactionRaw = await readTextFile(directoryHandle, PROJECT_SAVE_TRANSACTION_FILENAME)
  } catch {
    transactionRaw = null
  }
  const transaction = transactionRaw === null ? null : parseProjectSaveTransaction(transactionRaw)
  const boardsDirectoryHandle = await directoryHandle.getDirectoryHandle(WHITEBOARD_BOARDS_DIRECTORY)
  const boardEntries: Array<{ path: string; document: StoredFlowDocument }> = []
  await scanBoardDirectory(directoryHandle, boardsDirectoryHandle, WHITEBOARD_BOARDS_DIRECTORY, boardEntries)

  const boardByPath = new Map(boardEntries.map((entry) => [joinRelativePath(entry.path), entry.document]))
  const referencedBoards = manifest.boards.map((board) => boardByPath.get(joinRelativePath(board.path)))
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
    await withProjectSaveLock(`web:${manifest.id}`, async () => {
      const currentManifest = await readProjectManifestFromHandle(manifestHandle)
      if (currentManifest.id !== manifest.id || currentManifest.revision !== manifest.revision) {
        throw new Error('Project changed during recovery classification; reopen the project.')
      }
      let currentMetadata: string
      try { currentMetadata = await readTextFile(directoryHandle, PROJECT_SAVE_TRANSACTION_FILENAME) }
      catch (error) {
        if (error instanceof DOMException && error.name === 'NotFoundError') return
        throw error
      }
      if (currentMetadata !== transactionRaw) throw new Error('Recovery transaction changed; original metadata was retained.')
      if (decision.action === 'archive-metadata-and-load') {
        const archivePath = damagedTransactionArchivePath()
        await writeTextFile(directoryHandle, archivePath, currentMetadata)
        if (await readTextFile(directoryHandle, archivePath) !== currentMetadata) {
          throw new Error('Damaged transaction evidence could not be verified; original metadata was retained.')
        }
      } else if (transaction) {
        await deleteDirectoryIfExists(directoryHandle, joinRelativePath(PROJECT_SAVE_STAGING_DIRECTORY, transaction.transactionId))
      }
      await directoryHandle.removeEntry(PROJECT_SAVE_TRANSACTION_FILENAME)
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
  const activeDocument = loaded.snapshot.boards.find(board => board.document.id === options.preferredFlowId)?.document
    ?? loaded.snapshot.boards.find(board => board.document.id === loaded.snapshot.lastFlowId)?.document
    ?? loaded.snapshot.boards[0]?.document
  const selection = options.assetScope === 'none'
    ? { imageAssetIds: [], videoAssetIds: [] }
    : options.assetScope === 'active-board'
    ? { imageAssetIds: activeDocument ? collectDiagramImageAssetIds(activeDocument.nodes) : [],
        videoAssetIds: activeDocument ? activeDocument.nodes.flatMap(node => node.type === 'videoNode' && 'assetId' in node.data && typeof node.data.assetId === 'string' ? [node.data.assetId] : []) : [] }
    : undefined
  const { imageAssets, videoAssets, binaryAssets } = await readProjectAssets(directoryHandle, selection)

  return {
    ...loaded,
    manifestHandle,
    imageAssets,
    videoAssets,
    binaryAssets,
  }
}

export async function recoverProjectSaveTransaction(
  directoryHandle: FileSystemDirectoryHandle,
  action: 'restore-base' | 'complete-target',
) {
  const manifestHandle = await findProjectManifestHandle(directoryHandle)
  const initialManifest = await readProjectManifestFromHandle(manifestHandle)
  return withProjectSaveLock(`web:${initialManifest.id}`, async () => {
    const manifest = await readProjectManifestFromHandle(manifestHandle)
    if (manifest.id !== initialManifest.id) throw new Error('Project changed before recovery started.')
    const rawTransaction = await readTextFile(directoryHandle, PROJECT_SAVE_TRANSACTION_FILENAME)
    const transaction = parseProjectSaveTransaction(rawTransaction)
    if (!transaction || transaction.manifestTargetPath !== manifestHandle.name) {
      throw new Error('Project transaction metadata is invalid; automatic recovery is not safe.')
    }
    if (manifest.revision !== transaction.baseRevision) {
      throw new Error('Project revision changed; reopen the project before attempting recovery.')
    }
    const currentDocuments = new Map<string, StoredFlowDocument>()
    for (const entry of transaction.boardEntries) {
      try {
        currentDocuments.set(entry.targetPath, await readBoardDocumentFile(directoryHandle, entry.targetPath))
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error
      }
    }
    collectTransactionBoardRevisions({
      manifestRevision: manifest.revision, manifestBoards: manifest.boards,
      boardDocumentsByPath: currentDocuments, transaction,
    })

    // Validate every input before the first formal write. A bad later backup or
    // staged manifest must not leave earlier files partially restored.
    const restoreWrites: Array<{ path: string; contents: string }> = []
    const newPaths: string[] = []
    let targetManifestContents: string | undefined
    if (action === 'restore-base') {
      for (const entry of transaction.boardEntries) {
        const committed = manifest.boards.find(board => board.id === entry.boardId)
        if (!committed && !entry.existedAtBase) {
          newPaths.push(entry.targetPath)
          continue
        }
        if (!entry.existedAtBase || !entry.backupPath) {
          const current = currentDocuments.get(entry.targetPath)
          if (committed && current && (typeof committed.revision === 'number'
            ? current.revision === committed.revision
            : (current.revision ?? 0) <= transaction.baseRevision)) continue
          throw new Error(`Base backup missing for ${entry.boardId}`)
        }
        const contents = await readTextFile(directoryHandle, entry.backupPath)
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
      targetManifestContents = await readTextFile(directoryHandle, transaction.manifestStagedPath)
      const staged = parseProjectManifestContent(targetManifestContents)
      if (!staged || staged.id !== manifest.id || staged.revision !== transaction.targetRevision
        || transaction.boardEntries.some(entry => !staged.boards.some(board =>
          board.id === entry.boardId && joinRelativePath(board.path) === entry.targetPath))) {
        throw new Error('Target manifest staging verification failed.')
      }
      for (const board of staged.boards) {
        const doc = currentDocuments.get(joinRelativePath(board.path))
          ?? await readBoardDocumentFile(directoryHandle, board.path)
        if (doc.id !== board.id || (typeof board.revision === 'number' && doc.revision !== board.revision)) {
          throw new Error(`Target manifest board verification failed for ${board.id}`)
        }
      }
    }
    if (await readTextFile(directoryHandle, PROJECT_SAVE_TRANSACTION_FILENAME) !== rawTransaction) {
      throw new Error('Recovery transaction changed; no formal files were modified.')
    }
    for (const write of restoreWrites) await writeTextFile(directoryHandle, write.path, write.contents)
    for (const path of newPaths) await deleteFileIfExists(directoryHandle, path)
    if (targetManifestContents !== undefined) {
      await writeTextFile(directoryHandle, transaction.manifestTargetPath, targetManifestContents)
    }
    await directoryHandle.removeEntry(PROJECT_SAVE_TRANSACTION_FILENAME)
    await deleteDirectoryIfExists(directoryHandle, joinRelativePath(PROJECT_SAVE_STAGING_DIRECTORY, transaction.transactionId))
    return loadProjectFromDirectory(directoryHandle)
  })
}

export async function clearProjectLockAfterConfirmation(
  directoryHandle: FileSystemDirectoryHandle,
  expectedOwnerId: string,
) {
  const contents = await readTextFile(directoryHandle, PROJECT_SAVE_LOCK_FILENAME)
  const metadata = parseProjectLockMetadata(contents)
  if (!metadata || metadata.ownerId !== expectedOwnerId) {
    throw new Error('Project lock changed or is invalid; refusing to remove it.')
  }
  await deleteFileIfExists(directoryHandle, PROJECT_SAVE_LOCK_FILENAME)
}

export async function saveProjectToDirectory(options: {
  directoryHandle: FileSystemDirectoryHandle
  projectId: string
  projectTitle: string
  lastBoardId?: string
  folders: StoredFlowFolder[]
  boardSummaries: StoredFlowSummary[]
  documents: StoredFlowDocument[]
  imageAssets?: StoredImageAssetRecord[]
  videoAssets?: PortableVideoAssetRecord[]
  binaryAssets?: PortableProjectBinaryAssetRecord[]
}) {
  await ensureDirectoryHandle(options.directoryHandle, WHITEBOARD_BOARDS_DIRECTORY)
  await ensureDirectoryHandle(options.directoryHandle, WHITEBOARD_ASSETS_DIRECTORY)

  let previousManifest: WhiteboardProjectManifest | null = null
  let previousManifestHandle: FileSystemFileHandle | null = null
  try {
    previousManifestHandle = await findProjectManifestHandle(options.directoryHandle)
    previousManifest = await readProjectManifestFromHandle(previousManifestHandle)
  } catch {
    previousManifestHandle = null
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

  try {
    await writeProjectAssets({
      directoryHandle: options.directoryHandle,
      imageAssets: options.imageAssets,
      videoAssets: options.videoAssets,
      binaryAssets: options.binaryAssets,
    })
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : '未知错误'
    throw new Error(`项目资产归档失败：${errorMessage}`)
  }

  try {
    for (const { path, document } of nextBoardWrites) {
      await writeBoardDocumentFile(options.directoryHandle, path, document)
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : '未知错误'
    throw new Error(`白板文件写入失败：${errorMessage}`)
  }

  const manifestHandle = await writeProjectEntryFile({
    directoryHandle: options.directoryHandle,
    manifest,
    preferredFileName: previousManifestHandle?.name,
    shouldKeepPreferredFileName: previousManifest?.title === manifest.title,
  })

  for (const previousBoard of previousBoardsById.values()) {
    const nextPath = nextBoardPathsById.get(previousBoard.id)

    if (!nextPath || nextPath !== previousBoard.path) {
      await deleteFileIfExists(options.directoryHandle, previousBoard.path)
    }
  }

  return {
    manifest,
    manifestHandle,
    boardPathMap: Object.fromEntries(nextBoardPathsById),
  }
}
