import { withProjectSaveLock } from './projectSaveLock'
import {
  buildBoardFileName,
  deleteDirectoryIfExists,
  deleteFileIfExists,
  ensureDirectoryHandle,
  joinRelativePath,
  parseBoardFileContent,
  readTextFile,
  readBoardDocumentFile,
  sanitizePathSegment,
  serializeBoardDocumentFile,
  writeBoardDocumentFile,
  writeTextFile,
} from './boardFileStorage'
import {
  buildHostProjectEntryFileName,
  findHostProjectManifestPath,
  readHostBoardDocumentFile,
  readHostTextFileOptional,
  writeHostBoardDocumentFile,
  writeHostProjectAssets,
  writeHostProjectEntryFile,
} from './hostProjectStorage'
import {
  writeProjectAssets,
  type PortableProjectBinaryAssetRecord,
} from './projectDirectoryStorage'
import {
  WHITEBOARD_ASSET_INDEX_FILENAME,
  WHITEBOARD_ASSETS_DIRECTORY,
  WHITEBOARD_BOARDS_DIRECTORY,
  WHITEBOARD_IMAGE_ASSETS_DIRECTORY,
  WHITEBOARD_FILE_ASSETS_DIRECTORY,
  WHITEBOARD_PROJECT_ENTRY_EXTENSION,
  WHITEBOARD_PROJECT_MANIFEST_FILENAME,
  WHITEBOARD_VIDEO_ASSETS_DIRECTORY,
  normalizeProjectManifest,
  parseProjectManifestContent,
  readProjectManifestFromHandle,
  serializeProjectManifest,
  type WhiteboardProjectManifest,
  type WhiteboardProjectManifestBoard,
  type WhiteboardProjectManifestFolder,
} from './projectManifestStorage'
import {
  parseFlowDocumentInput,
  type StoredFlowDocument,
  type StoredFlowFolder,
  type StoredFlowSummary,
} from './flowStorage'
import type { StoredImageAssetRecord } from './imageAssetStorage'
import type { PortableVideoAssetRecord } from './videoAssetStorage'
import type { DesktopHost, ProjectRootToken } from '../platform'
import { normalizePersistentEdges, normalizePersistentNodes } from './boardRuntimeSnapshot'
import {
  PROJECT_SAVE_STAGING_DIRECTORY,
  PROJECT_SAVE_TRANSACTION_FILENAME,
  PROJECT_SAVE_TRANSACTION_FORMAT,
  assertRevisionTransition,
  serializeProjectSaveTransaction,
  type ProjectSaveTransaction,
} from './projectPersistenceRecovery'

type BoardPathDocument = Pick<StoredFlowDocument, 'id' | 'title'>

type DirectoryHandleWithEntries = FileSystemDirectoryHandle & {
  entries(): AsyncIterableIterator<[string, FileSystemHandle]>
}

export type SaveProjectStage =
  | 'resolve-project-directory'
  | 'build-active-document'
  | 'resolve-active-board-path'
  | 'read-current-revision'
  | 'revision-conflict'
  | 'invalid-revision'
  | 'project-locked'
  | 'prepare-transaction'
  | 'stage-boards'
  | 'commit-boards'
  | 'commit-manifest'
  | 'cleanup-transaction'
  | 'recovery-required'
  | 'write-active-board'
  | 'verify-active-board'
  | 'write-other-boards'
  | 'write-assets'
  | 'write-manifest'
  | 'readback-project'
  | 'update-recent-project'

export type SaveError = {
  code?: string
  stage: SaveProjectStage
  message: string
  path?: string
  cause?: unknown
}

export type SaveWarning = SaveError

export type SavePerformanceLogger = {
  mark(stage: string, details?: Record<string, unknown>): void
  skip(stage: string, details?: Record<string, unknown>): void
  measure<T>(stage: string, operation: () => Promise<T>, details?: Record<string, unknown>): Promise<T>
  measureSync<T>(stage: string, operation: () => T, details?: Record<string, unknown>): T
}

export type SaveProjectSuccess = {
  ok: true
  status: 'success'
  errors: []
  projectId: string
  projectTitle: string
  activeBoardId: string
  activeBoardPath: string
  manifestPath: string
  savedBoardCount: number
  warnings: SaveWarning[]
  manifest: WhiteboardProjectManifest
  manifestHandle: FileSystemFileHandle
  boardPathMap: Record<string, string>
  documents: StoredFlowDocument[]
  savedBoardIds: string[]
  performance: {
    dirtyBoardCount: number
    writtenBoardCount: number
    stagedAssetCount: number
    writtenAssetCount: number
    skippedExistingAssetCount: number
    bytesWritten: number
    durationMs: number
  }
}

export type SaveProjectFailure = {
  ok: false
  status: 'failed'
  code?: string
  stage: SaveProjectStage
  message: string
  path?: string
  cause?: unknown
  errors: SaveError[]
}

export type SaveProjectPartial = {
  ok: false
  status: 'partial'
  code?: string
  stage: SaveProjectStage
  message: string
  path?: string
  cause?: unknown
  errors: SaveError[]
  warnings: SaveWarning[]
}

export type SaveProjectResult = SaveProjectSuccess | SaveProjectPartial | SaveProjectFailure

export type RenameProjectEntrySuccess = {
  ok: true
  projectId: string
  projectTitle: string
  manifestPath: string
  manifest: WhiteboardProjectManifest
  manifestHandle: FileSystemFileHandle
}

export type RenameProjectEntryResult = RenameProjectEntrySuccess | SaveProjectFailure

export type SaveCurrentProjectOptions = {
  directoryHandle: FileSystemDirectoryHandle | null
  projectId: string
  projectTitle: string
  activeBoardId: string
  activeDocument: StoredFlowDocument | null
  allDocuments: StoredFlowDocument[]
  folders: StoredFlowFolder[]
  boardSummaries: StoredFlowSummary[]
  boardPathMap?: Record<string, string>
  projectManifest?: WhiteboardProjectManifest | null
  imageAssets?: StoredImageAssetRecord[]
  videoAssets?: PortableVideoAssetRecord[]
  binaryAssets?: PortableProjectBinaryAssetRecord[]
  dirtyBoardIds?: string[]
  saveKind?: 'incremental' | 'full-copy'
  warnings?: SaveWarning[]
  perfLogger?: SavePerformanceLogger
  revision: number
  expectedPreviousRevision: number
  failureInjector?: (point: SaveFailurePoint) => void | Promise<void>
}

export type SaveFailurePoint =
  | 'after-transaction-created'
  | 'after-first-board-staged'
  | 'after-all-boards-staged'
  | 'after-first-board-replaced'
  | 'after-all-boards-replaced'
  | 'before-manifest-write'
  | 'after-manifest-staged'
  | 'after-manifest-replaced'
  | 'before-transaction-cleanup'

export type SaveCurrentHostProjectOptions = Omit<SaveCurrentProjectOptions, 'directoryHandle'> & {
  host: DesktopHost
  projectRoot: ProjectRootToken | null
  manifestPath?: string
}

function measureSaveStage<T>(
  perfLogger: SavePerformanceLogger | undefined,
  stage: string,
  operation: () => Promise<T>,
  details?: Record<string, unknown>,
) {
  return perfLogger
    ? perfLogger.measure(stage, operation, details)
    : operation()
}

function measureSaveStageSync<T>(
  perfLogger: SavePerformanceLogger | undefined,
  stage: string,
  operation: () => T,
  details?: Record<string, unknown>,
) {
  return perfLogger
    ? perfLogger.measureSync(stage, operation, details)
    : operation()
}

function normalizePath(path: string | undefined | null) {
  if (!path || path.trim().length === 0) {
    return ''
  }

  return joinRelativePath(path)
}

function buildFolderPath(name: string) {
  return joinRelativePath(WHITEBOARD_BOARDS_DIRECTORY, sanitizePathSegment(name))
}

function buildBoardPath(document: BoardPathDocument, folderPath?: string) {
  return joinRelativePath(folderPath ?? WHITEBOARD_BOARDS_DIRECTORY, buildBoardFileName(document))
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

function buildProjectEntryFileName(projectTitle: string) {
  return `${sanitizePathSegment(projectTitle || 'flow-whiteboard')}${WHITEBOARD_PROJECT_ENTRY_EXTENSION}`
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
      // Keep looking for a valid project entry file.
    }
  }

  return directoryHandle.getFileHandle(WHITEBOARD_PROJECT_MANIFEST_FILENAME, { create: true })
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

  const message = lastError instanceof Error ? lastError.message : 'Unknown error'
  throw new Error(`Project entry file write failed: ${message}`)
}

function createFailure(
  stage: SaveProjectStage,
  error: unknown,
  path?: string,
): SaveProjectFailure {
  const code = error && typeof error === 'object' && 'code' in error && typeof (error as { code?: unknown }).code === 'string'
    ? (error as { code: string }).code
    : stage
  const saveError: SaveError = {
    code,
    stage,
    path,
    message: error instanceof Error ? error.message : String(error),
    cause: error,
  }

  return {
    ok: false,
    status: 'failed',
    code,
    stage,
    path,
    message: saveError.message,
    cause: error,
    errors: [saveError],
  }
}

function createPartial(
  stage: SaveProjectStage,
  error: unknown,
  warnings: SaveWarning[],
  path?: string,
): SaveProjectPartial {
  const code = error && typeof error === 'object' && 'code' in error && typeof (error as { code?: unknown }).code === 'string'
    ? (error as { code: string }).code
    : stage
  const saveError: SaveError = {
    code,
    stage,
    path,
    message: error instanceof Error ? error.message : String(error),
    cause: error,
  }

  return {
    ok: false,
    status: 'partial',
    code,
    stage,
    path,
    message: saveError.message,
    cause: error,
    errors: [saveError],
    warnings: [...warnings, saveError],
  }
}

export function getBoardDocumentStableSignature(document: Pick<
  StoredFlowDocument,
  'id' | 'title' | 'updatedAt' | 'canvasColor' | 'nodes' | 'edges' | 'viewport' | 'schemaVersion' | 'revision'
>) {
  const normalizedDocument = parseFlowDocumentInput(document.id, document) ?? document

  return JSON.stringify({
    id: normalizedDocument.id,
    schemaVersion: normalizedDocument.schemaVersion ?? 1,
    revision: normalizedDocument.revision ?? 0,
    title: normalizedDocument.title,
    nodes: normalizedDocument.nodes,
    edges: normalizedDocument.edges,
    viewport: normalizedDocument.viewport,
    canvasColor: normalizedDocument.canvasColor,
  })
}

export function resolveActiveBoardPath(
  document: Pick<StoredFlowDocument, 'id' | 'title'>,
  boardPathMap: Record<string, string> | undefined,
  manifest: WhiteboardProjectManifest | null | undefined,
  fallbackFolderPath?: string,
) {
  const mappedPath = normalizePath(boardPathMap?.[document.id])
  if (mappedPath) {
    return mappedPath
  }

  const manifestPath = normalizePath(manifest?.boards.find((board) => board.id === document.id)?.path)
  if (manifestPath) {
    return manifestPath
  }

  return buildBoardPath(document, fallbackFolderPath)
}

export async function renameProjectEntryFile(options: {
  directoryHandle: FileSystemDirectoryHandle | null
  projectId: string
  projectTitle: string
  projectManifest?: WhiteboardProjectManifest | null
  perfLogger?: SavePerformanceLogger
}): Promise<RenameProjectEntryResult> {
  if (!options.directoryHandle) {
    return createFailure('resolve-project-directory', new Error('Project directory is not available'))
  }

  const directoryHandle = options.directoryHandle
  let previousManifest: WhiteboardProjectManifest | null = options.projectManifest ?? null
  let previousManifestHandle: FileSystemFileHandle | null = null
  let previousManifestFileName: string | undefined

  try {
    await measureSaveStage(
      options.perfLogger,
      'read-previous-manifest',
      async () => {
        previousManifestHandle = await findProjectManifestHandle(directoryHandle)
        previousManifestFileName = previousManifestHandle.name
        previousManifest = await readProjectManifestFromHandle(previousManifestHandle)
      },
    )
  } catch (error) {
    if (!previousManifest) {
      return createFailure('write-manifest', error)
    }
  }

  if (!previousManifest) {
    return createFailure('write-manifest', new Error('Project manifest is not available'))
  }

  const existingManifest = previousManifest
  const timestamp = new Date().toISOString()
  const manifest = normalizeProjectManifest(
    {
      ...existingManifest,
      id: options.projectId,
      title: options.projectTitle,
      updatedAt: timestamp,
    },
    {
      id: options.projectId,
      title: options.projectTitle,
      createdAt: existingManifest.createdAt,
      updatedAt: timestamp,
    },
  )

  let manifestHandle: FileSystemFileHandle

  try {
    manifestHandle = await measureSaveStage(
      options.perfLogger,
      'write-manifest',
      () => writeProjectEntryFile({
        directoryHandle,
        manifest,
        preferredFileName: previousManifestFileName,
        shouldKeepPreferredFileName: existingManifest.title === manifest.title,
      }),
      {
        previousFileName: previousManifestFileName,
        nextFileName: buildProjectEntryFileName(manifest.title),
      },
    )
  } catch (error) {
    return createFailure('write-manifest', error, previousManifestFileName)
  }

  try {
    await measureSaveStage(
      options.perfLogger,
      'readback-project',
      async () => {
        const manifestReadback = await readProjectManifestFromHandle(manifestHandle)

        if (manifestReadback.id !== manifest.id || manifestReadback.title !== manifest.title) {
          throw new Error('project entry rename readback mismatch')
        }
      },
      {
        path: manifestHandle.name,
      },
    )
  } catch (error) {
    return createFailure('readback-project', error, manifestHandle.name)
  }

  return {
    ok: true,
    projectId: manifest.id,
    projectTitle: manifest.title,
    manifestPath: manifestHandle.name,
    manifest,
    manifestHandle,
  }
}

function buildManifestFolders(
  folders: StoredFlowFolder[],
  previousManifest: WhiteboardProjectManifest | null,
) {
  const previousFoldersById = new Map(previousManifest?.folders.map((folder) => [folder.id, folder]) ?? [])
  const usedFolderPaths = new Set<string>()

  return folders.map((folder, index): WhiteboardProjectManifestFolder => {
    const previousFolder = previousFoldersById.get(folder.id)
    const desiredPath = previousFolder && previousFolder.name === folder.name
      ? previousFolder.path
      : buildFolderPath(folder.name)
    const path = ensureUniqueFolderPath(normalizePath(desiredPath) || buildFolderPath(folder.name), usedFolderPaths)

    return {
      id: folder.id,
      name: folder.name,
      order: typeof folder.order === 'number' ? folder.order : index,
      path,
    }
  })
}

function buildSavePlan(options: {
  projectId: string
  projectTitle: string
  activeBoardId: string
  activeDocument: StoredFlowDocument | null
  allDocuments: StoredFlowDocument[]
  folders: StoredFlowFolder[]
  boardSummaries: StoredFlowSummary[]
  boardPathMap?: Record<string, string>
  previousManifest: WhiteboardProjectManifest | null
  dirtyBoardIds?: string[]
  forceAllBoards?: boolean
  revision: number
}) {
  const timestamp = new Date().toISOString()
  const documentsById = new Map(options.allDocuments.map((document) => [document.id, document]))
  if (options.activeDocument) documentsById.set(options.activeDocument.id, options.activeDocument)

  const summariesById = new Map(options.boardSummaries.map((summary) => [summary.id, summary]))
  if (options.activeDocument && !summariesById.has(options.activeDocument.id)) {
    summariesById.set(options.activeDocument.id, {
      id: options.activeDocument.id,
      title: options.activeDocument.title,
      updatedAt: options.activeDocument.updatedAt,
      pinned: false,
      order: options.boardSummaries.length,
      canvasColor: options.activeDocument.canvasColor,
      nodeCount: options.activeDocument.nodes.length,
      edgeCount: options.activeDocument.edges.length,
      previewNodes: [],
    })
  }

  for (const document of options.allDocuments) {
    if (!summariesById.has(document.id)) {
      summariesById.set(document.id, {
        id: document.id,
        title: document.title,
        updatedAt: document.updatedAt,
        pinned: false,
        order: summariesById.size,
        canvasColor: document.canvasColor,
        nodeCount: document.nodes.length,
        edgeCount: document.edges.length,
        previewNodes: [],
      })
    }
  }

  const manifestFolders = buildManifestFolders(options.folders, options.previousManifest)
  const folderPathById = new Map(manifestFolders.map((folder) => [folder.id, folder.path]))
  const activeSummary = options.activeDocument ? summariesById.get(options.activeDocument.id) : undefined
  const activeFolderPath = activeSummary?.folderId ? folderPathById.get(activeSummary.folderId) : undefined
  const activeBoardPath = options.activeDocument ? resolveActiveBoardPath(
    options.activeDocument,
    options.boardPathMap,
    options.previousManifest,
    activeFolderPath,
  ) : ''
  const usedBoardPaths = new Set(activeBoardPath ? [activeBoardPath] : [])
  const previousBoardsById = new Map(options.previousManifest?.boards.map((board) => [board.id, board]) ?? [])
  const manifestBoards: WhiteboardProjectManifestBoard[] = []
  const boardPathMap = new Map<string, string>(options.activeDocument ? [[options.activeDocument.id, activeBoardPath]] : [])
  const boardWrites: Array<{ path: string; document: StoredFlowDocument }> = []
  const dirtyBoardIds = new Set(options.dirtyBoardIds ?? [])
  const shouldWriteAllBoards = options.forceAllBoards || options.dirtyBoardIds === undefined

  for (const summary of summariesById.values()) {
    const document = documentsById.get(summary.id)

    if (!document) {
      continue
    }

    let boardPath = activeBoardPath

    if (summary.id !== options.activeDocument?.id) {
      const mappedPath = normalizePath(options.boardPathMap?.[summary.id])
      const previousPath = normalizePath(previousBoardsById.get(summary.id)?.path)
      const folderPath = summary.folderId ? folderPathById.get(summary.folderId) : undefined
      const desiredPath = mappedPath || previousPath || buildBoardPath(document, folderPath)
      boardPath = ensureUniqueBoardPath(desiredPath, usedBoardPaths)
    }

    const previousBoard = previousBoardsById.get(summary.id)
    const shouldWriteBoard = shouldWriteAllBoards
      || dirtyBoardIds.has(summary.id)
      || !previousBoard
      || normalizePath(previousBoard.path) !== boardPath
    const boardRevision = shouldWriteBoard
      ? options.revision
      : previousBoard?.revision
        ?? document.revision
        ?? options.previousManifest?.revision
        ?? 0
    const persistedDocument: StoredFlowDocument = shouldWriteBoard
      ? {
          ...document,
          schemaVersion: 1,
          revision: options.revision,
          nodes: normalizePersistentNodes(document.nodes),
          edges: normalizePersistentEdges(document.edges),
        }
      : {
          ...document,
          schemaVersion: document.schemaVersion ?? 1,
          revision: boardRevision,
          updatedAt: previousBoard?.updatedAt ?? document.updatedAt,
        }

    manifestBoards.push({
      id: summary.id,
      title: persistedDocument.title,
      updatedAt: persistedDocument.updatedAt,
      pinned: summary.pinned,
      order: summary.order,
      folderId: summary.folderId,
      canvasColor: persistedDocument.canvasColor,
      path: boardPath,
      revision: boardRevision,
    })
    boardPathMap.set(summary.id, boardPath)
    documentsById.set(summary.id, persistedDocument)
    if (shouldWriteBoard) {
      boardWrites.push({
        path: boardPath,
        document: persistedDocument,
      })
    }
  }

  const manifest = normalizeProjectManifest(
    {
      id: options.projectId,
      title: options.projectTitle,
      createdAt: options.previousManifest?.createdAt ?? timestamp,
      updatedAt: timestamp,
      lastBoardId: options.activeDocument?.id,
      lastBoardPath: activeBoardPath || undefined,
      folders: manifestFolders,
      boards: manifestBoards,
      revision: options.revision,
      persistenceProtocol: 'transaction-v1',
    },
    {
      id: options.projectId,
      title: options.projectTitle,
      createdAt: options.previousManifest?.createdAt ?? timestamp,
      updatedAt: timestamp,
    },
  )

  return {
    activeBoardPath,
    boardPathMap: Object.fromEntries(boardPathMap),
    boardWrites,
    documents: Array.from(documentsById.values()),
    manifest,
  }
}

function createProjectSaveTransaction(options: {
  baseRevision: number
  targetRevision: number
  manifestTargetPath: string
  boardWrites: Array<{ path: string; document: StoredFlowDocument }>
}): ProjectSaveTransaction {
  assertRevisionTransition(options.baseRevision, options.targetRevision)
  const transactionId = crypto.randomUUID()
  const transactionDirectory = joinRelativePath(PROJECT_SAVE_STAGING_DIRECTORY, transactionId)
  return {
    format: PROJECT_SAVE_TRANSACTION_FORMAT,
    transactionId,
    baseRevision: options.baseRevision,
    targetRevision: options.targetRevision,
    state: 'preparing',
    createdAt: new Date().toISOString(),
    boardEntries: options.boardWrites.map(({ path, document }, index) => ({
      boardId: document.id,
      targetPath: path,
      stagedPath: joinRelativePath(transactionDirectory, `board-${index}-${sanitizePathSegment(document.id)}.json`),
      backupPath: joinRelativePath(transactionDirectory, `backup-${index}-${sanitizePathSegment(document.id)}.json`),
      existedAtBase: false,
    })),
    manifestTargetPath: options.manifestTargetPath,
    manifestStagedPath: joinRelativePath(transactionDirectory, 'manifest.json'),
  }
}

async function injectSaveFailure(options: SaveCurrentProjectOptions, point: SaveFailurePoint) {
  await options.failureInjector?.(point)
}

async function writeWebTransactionMetadata(
  directoryHandle: FileSystemDirectoryHandle,
  transaction: ProjectSaveTransaction,
) {
  await writeTextFile(directoryHandle, PROJECT_SAVE_TRANSACTION_FILENAME, serializeProjectSaveTransaction(transaction))
}

async function prepareWebProjectTransaction(options: {
  directoryHandle: FileSystemDirectoryHandle
  saveOptions: SaveCurrentProjectOptions
  savePlan: ReturnType<typeof buildSavePlan>
  manifestTargetPath: string
}) {
  const transaction = createProjectSaveTransaction({
    baseRevision: options.saveOptions.expectedPreviousRevision,
    targetRevision: options.saveOptions.revision,
    manifestTargetPath: options.manifestTargetPath,
    boardWrites: options.savePlan.boardWrites,
  })
  await writeWebTransactionMetadata(options.directoryHandle, transaction)
  await injectSaveFailure(options.saveOptions, 'after-transaction-created')

  for (let index = 0; index < transaction.boardEntries.length; index += 1) {
    const entry = transaction.boardEntries[index]
    const boardWrite = options.savePlan.boardWrites[index]
    let baseContents: string | null = null
    try {
      baseContents = await readTextFile(options.directoryHandle, entry.targetPath)
    } catch {
      baseContents = null
    }
    if (baseContents !== null) {
      const baseDocument = parseBoardFileContent(entry.targetPath, baseContents)
      if (baseDocument.id !== entry.boardId || (baseDocument.revision ?? 0) > transaction.baseRevision) {
        throw new Error(`Base board verification failed: ${entry.targetPath}`)
      }
      if (!entry.backupPath) throw new Error(`Backup path missing: ${entry.targetPath}`)
      await writeTextFile(options.directoryHandle, entry.backupPath, baseContents)
      entry.existedAtBase = true
      await writeWebTransactionMetadata(options.directoryHandle, transaction)
    } else {
      entry.existedAtBase = false
      entry.backupPath = undefined
      await writeWebTransactionMetadata(options.directoryHandle, transaction)
    }
    const serialized = serializeBoardDocumentFile(boardWrite.document)
    await writeTextFile(options.directoryHandle, entry.stagedPath, serialized)
    const stagedDocument = parseBoardFileContent(entry.stagedPath, await readTextFile(options.directoryHandle, entry.stagedPath))
    if (!stagedDocument || stagedDocument.id !== entry.boardId || stagedDocument.revision !== transaction.targetRevision) {
      throw new Error(`Staged board verification failed: ${entry.stagedPath}`)
    }
    if (index === 0) await injectSaveFailure(options.saveOptions, 'after-first-board-staged')
  }
  await injectSaveFailure(options.saveOptions, 'after-all-boards-staged')
  transaction.state = 'boards-written'
  await writeWebTransactionMetadata(options.directoryHandle, transaction)
  return transaction
}

async function stageWebManifest(options: {
  directoryHandle: FileSystemDirectoryHandle
  saveOptions: SaveCurrentProjectOptions
  transaction: ProjectSaveTransaction
  manifest: WhiteboardProjectManifest
}) {
  options.transaction.state = 'committing'
  await writeWebTransactionMetadata(options.directoryHandle, options.transaction)
  await injectSaveFailure(options.saveOptions, 'before-manifest-write')
  await writeTextFile(options.directoryHandle, options.transaction.manifestStagedPath, serializeProjectManifest(options.manifest))
  const stagedManifest = parseProjectManifestContent(await readTextFile(options.directoryHandle, options.transaction.manifestStagedPath))
  if (!stagedManifest || stagedManifest.revision !== options.transaction.targetRevision) {
    throw new Error('Staged manifest verification failed')
  }
  await injectSaveFailure(options.saveOptions, 'after-manifest-staged')
}

async function cleanupWebTransaction(directoryHandle: FileSystemDirectoryHandle, transaction: ProjectSaveTransaction) {
  await deleteFileIfExists(directoryHandle, PROJECT_SAVE_TRANSACTION_FILENAME)
  await deleteDirectoryIfExists(directoryHandle, joinRelativePath(PROJECT_SAVE_STAGING_DIRECTORY, transaction.transactionId))
}

export async function saveCurrentProject(options: SaveCurrentProjectOptions): Promise<SaveProjectResult> {
  return withProjectSaveLock(`web:${options.projectId}`, () => saveCurrentProjectUnlocked(options))
}

async function saveCurrentProjectUnlocked(options: SaveCurrentProjectOptions): Promise<SaveProjectResult> {
  const saveStartedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
  try {
    assertRevisionTransition(options.expectedPreviousRevision, options.revision)
  } catch (error) {
    return createFailure('invalid-revision', error)
  }
  const warnings = [...(options.warnings ?? [])]
  const perfLogger = options.perfLogger
  // Structure-only saves are valid, including deletion of the final board.
  const activeDocument = options.activeDocument
    ?? options.allDocuments.find(document => document.id === options.activeBoardId)
    ?? options.allDocuments[0]
    ?? null

  if (!options.directoryHandle) {
    return createFailure('resolve-project-directory', new Error('Project directory is not available'))
  }

  const directoryHandle = options.directoryHandle

  try {
    await readTextFile(directoryHandle, PROJECT_SAVE_TRANSACTION_FILENAME)
    return createFailure(
      'recovery-required',
      new Error('An unfinished project save transaction must be coordinated before another save starts.'),
      PROJECT_SAVE_TRANSACTION_FILENAME,
    )
  } catch {
    // No transaction metadata means saving may proceed.
  }

  try {
    await measureSaveStage(
      perfLogger,
      'resolve-project-directory',
      async () => {
        await ensureDirectoryHandle(directoryHandle, WHITEBOARD_BOARDS_DIRECTORY)
        await ensureDirectoryHandle(directoryHandle, WHITEBOARD_ASSETS_DIRECTORY)
        await ensureDirectoryHandle(directoryHandle, joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_IMAGE_ASSETS_DIRECTORY))
        await ensureDirectoryHandle(directoryHandle, joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_VIDEO_ASSETS_DIRECTORY))
        await ensureDirectoryHandle(directoryHandle, joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_FILE_ASSETS_DIRECTORY))
      },
    )
  } catch (error) {
    const failure = createFailure('resolve-project-directory', error)
    console.info('[flow-whiteboard] save-project', failure)
    return failure
  }

  let previousManifest: WhiteboardProjectManifest | null = options.projectManifest ?? null
  let previousManifestHandle: FileSystemFileHandle | null = null
  let previousManifestFileName: string | undefined

  try {
    await measureSaveStage(
      perfLogger,
      'read-previous-manifest',
      async () => {
        previousManifestHandle = await findProjectManifestHandle(directoryHandle)
        previousManifestFileName = previousManifestHandle.name
        const manifestFile = await previousManifestHandle.getFile()
        previousManifest = manifestFile.size > 0
          ? await readProjectManifestFromHandle(previousManifestHandle)
          : null
      },
    )
  } catch (error) {
    if (options.saveKind === 'full-copy') {
      previousManifest = null
      previousManifestHandle = null
      previousManifestFileName = undefined
    } else {
    const failure = createFailure('read-current-revision', error, previousManifestFileName)
    console.info('[flow-whiteboard] save-project', failure)
    return failure
    }
  }

  try {
    assertExpectedRevision(options.expectedPreviousRevision, previousManifest?.revision ?? 0)
  } catch (error) {
    const failure = createFailure('revision-conflict', error, previousManifestFileName)
    console.info('[flow-whiteboard] save-project', failure)
    return failure
  }

  let savePlan: ReturnType<typeof buildSavePlan>
  try {
    savePlan = measureSaveStageSync(
      perfLogger,
      'build-save-plan',
      () => buildSavePlan({
        projectId: options.projectId,
        projectTitle: options.projectTitle,
        activeBoardId: options.activeBoardId,
        activeDocument,
        allDocuments: options.allDocuments,
        folders: options.folders,
        boardSummaries: options.boardSummaries,
        boardPathMap: options.boardPathMap,
        previousManifest,
        dirtyBoardIds: options.dirtyBoardIds,
        forceAllBoards: options.saveKind === 'full-copy',
        revision: options.revision,
      }),
      {
        boardCount: options.allDocuments.length,
      },
    )
  } catch (error) {
    const failure = createFailure('resolve-active-board-path', error)
    console.info('[flow-whiteboard] save-project', failure)
    return failure
  }

  if (savePlan.manifest.boards.length === 0) {
    try { await ensureDirectoryHandle(directoryHandle, WHITEBOARD_BOARDS_DIRECTORY) }
    catch (error) { return createFailure('resolve-project-directory', error, WHITEBOARD_BOARDS_DIRECTORY) }
  }

  let assetWriteSummary = {
    stagedAssetCount: 0,
    writtenAssetCount: 0,
    skippedExistingAssetCount: 0,
    bytesWritten: 0,
  }
  const hasAssetWrites = options.saveKind === 'full-copy'
    || (options.imageAssets?.length ?? 0) > 0
    || (options.videoAssets?.length ?? 0) > 0
    || (options.binaryAssets?.length ?? 0) > 0

  if (hasAssetWrites) {
    try {
      assetWriteSummary = await measureSaveStage(
        perfLogger,
        'writeProjectAssets',
        () => writeProjectAssets({
          directoryHandle,
          imageAssets: options.imageAssets ?? [],
          videoAssets: options.videoAssets ?? [],
          binaryAssets: options.binaryAssets ?? [],
          mode: 'merge',
          perfLogger,
        }),
        {
          imageCount: options.imageAssets?.length ?? 0,
          videoCount: options.videoAssets?.length ?? 0,
          binaryCount: options.binaryAssets?.length ?? 0,
        },
      )
    } catch (error) {
      const partial = createPartial(
        'write-assets',
        error,
        warnings,
        joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_ASSET_INDEX_FILENAME),
      )
      console.info('[flow-whiteboard] save-project', partial)
      return partial
    }
  } else {
    perfLogger?.skip('writeProjectAssets', {
      reason: 'no-staged-assets',
      imageCount: 0,
      videoCount: 0,
    })
  }

  const keepPreviousManifestPath = previousManifest?.title === savePlan.manifest.title
    && previousManifestFileName?.endsWith(WHITEBOARD_PROJECT_ENTRY_EXTENSION)
  const transactionManifestPath = keepPreviousManifestPath && previousManifestFileName
    ? previousManifestFileName
    : buildProjectEntryFileName(savePlan.manifest.title)
  let webTransaction: ProjectSaveTransaction
  try {
    webTransaction = await prepareWebProjectTransaction({
      directoryHandle,
      saveOptions: options,
      savePlan,
      manifestTargetPath: transactionManifestPath,
    })
  } catch (error) {
    const failure = createFailure('stage-boards', error, PROJECT_SAVE_TRANSACTION_FILENAME)
    console.info('[flow-whiteboard] save-project', failure)
    return failure
  }

  const activeBoardWrite = savePlan.boardWrites.find(({ document }) => document.id === activeDocument?.id)

  if (activeBoardWrite) {
    try {
      await measureSaveStage(
        perfLogger,
        'write-active-board',
        () => writeBoardDocumentFile(directoryHandle, activeBoardWrite.path, activeBoardWrite.document),
        {
          path: activeBoardWrite.path,
          nodeCount: activeDocument?.nodes.length ?? 0,
          edgeCount: activeDocument?.edges.length ?? 0,
        },
      )
      await injectSaveFailure(options, 'after-first-board-replaced')
    } catch (error) {
      const failure = createFailure('write-active-board', error, activeBoardWrite.path)
      console.info('[flow-whiteboard] save-project', failure)
      return failure
    }
  } else {
    perfLogger?.skip('write-active-board', {
      reason: 'active-board-not-dirty',
      path: savePlan.activeBoardPath,
    })
  }

  if (activeBoardWrite) {
    try {
      await measureSaveStage(
        perfLogger,
        'verify-active-board',
        async () => {
          const verifiedDocument = await readBoardDocumentFile(directoryHandle, activeBoardWrite.path)
          if (getBoardDocumentStableSignature(verifiedDocument) !== getBoardDocumentStableSignature(activeBoardWrite.document)) {
            throw new Error('readback signature mismatch')
          }
        },
        {
          path: activeBoardWrite.path,
        },
      )
    } catch (error) {
      const failure = createFailure('verify-active-board', error, activeBoardWrite.path)
      console.info('[flow-whiteboard] save-project', failure)
      return failure
    }
  } else {
    perfLogger?.skip('verify-active-board', {
      reason: 'active-board-not-written',
      path: savePlan.activeBoardPath,
    })
  }

  try {
    const otherBoardWrites = savePlan.boardWrites.filter(({ document }) => document.id !== activeDocument?.id)
    await measureSaveStage(
      perfLogger,
      'write-other-boards',
      async () => {
        for (const { path, document } of otherBoardWrites) {
          await writeBoardDocumentFile(directoryHandle, path, document)
        }
      },
      {
        boardCount: otherBoardWrites.length,
      },
    )
    await injectSaveFailure(options, 'after-all-boards-replaced')

  } catch (error) {
    const failure = createFailure('write-other-boards', error)
    console.info('[flow-whiteboard] save-project', failure)
    return failure
  }

  let manifestHandle: FileSystemFileHandle
  try {
    await stageWebManifest({
      directoryHandle,
      saveOptions: options,
      transaction: webTransaction,
      manifest: savePlan.manifest,
    })
    manifestHandle = await measureSaveStage(
      perfLogger,
      'write-manifest',
      () => writeProjectEntryFile({
        directoryHandle,
        manifest: savePlan.manifest,
        preferredFileName: previousManifestFileName,
        shouldKeepPreferredFileName: previousManifest?.title === savePlan.manifest.title,
      }),
      {
        preferredFileName: previousManifestFileName,
        nextFileName: buildProjectEntryFileName(savePlan.manifest.title),
      },
    )
    if (manifestHandle.name !== transactionManifestPath) {
      throw new Error(`Manifest transaction target mismatch: expected ${transactionManifestPath}, wrote ${manifestHandle.name}`)
    }
    await injectSaveFailure(options, 'after-manifest-replaced')
  } catch (error) {
    const failure = createFailure('commit-manifest', error, transactionManifestPath)
    console.info('[flow-whiteboard] save-project', failure)
    return failure
  }

  try {
    await measureSaveStage(
      perfLogger,
      'readback-project',
      async () => {
        const manifestReadback = await readProjectManifestFromHandle(manifestHandle)
        const manifestBoardPath = activeDocument
          ? normalizePath(manifestReadback.boards.find((board) => board.id === activeDocument.id)?.path)
          : ''

        if (manifestReadback.id !== savePlan.manifest.id || manifestBoardPath !== savePlan.activeBoardPath) {
          throw new Error('manifest readback does not reference active board path')
        }

        if (activeBoardWrite) {
          const verifiedDocument = await readBoardDocumentFile(directoryHandle, activeBoardWrite.path)
          if (getBoardDocumentStableSignature(verifiedDocument) !== getBoardDocumentStableSignature(activeBoardWrite.document)) {
            throw new Error('active board changed after manifest write')
          }
        }
      },
      {
        path: savePlan.activeBoardPath,
      },
    )
  } catch (error) {
    const failure = createFailure('readback-project', error, savePlan.activeBoardPath)
    console.info('[flow-whiteboard] save-project', failure)
    return failure
  }

  try {
    await injectSaveFailure(options, 'before-transaction-cleanup')
    await cleanupWebTransaction(directoryHandle, webTransaction)
  } catch (error) {
    const failure = createFailure('cleanup-transaction', error, PROJECT_SAVE_TRANSACTION_FILENAME)
    console.info('[flow-whiteboard] save-project', failure)
    return failure
  }

  const result: SaveProjectSuccess = {
    ok: true,
    status: 'success',
    errors: [],
    projectId: savePlan.manifest.id,
    projectTitle: savePlan.manifest.title,
    activeBoardId: activeDocument?.id ?? '',
    activeBoardPath: savePlan.activeBoardPath,
    manifestPath: manifestHandle.name,
    savedBoardCount: savePlan.boardWrites.length,
    warnings,
    manifest: savePlan.manifest,
    manifestHandle,
    boardPathMap: savePlan.boardPathMap,
    documents: savePlan.documents,
    savedBoardIds: savePlan.boardWrites.map((write) => write.document.id),
    performance: {
      dirtyBoardCount: options.saveKind === 'full-copy'
        ? savePlan.manifest.boards.length
        : new Set(options.dirtyBoardIds ?? []).size,
      writtenBoardCount: savePlan.boardWrites.length,
      stagedAssetCount: assetWriteSummary.stagedAssetCount,
      writtenAssetCount: assetWriteSummary.writtenAssetCount,
      skippedExistingAssetCount: assetWriteSummary.skippedExistingAssetCount,
      bytesWritten: assetWriteSummary.bytesWritten
        + savePlan.boardWrites.reduce(
          (total, write) => total + new TextEncoder().encode(serializeBoardDocumentFile(write.document)).byteLength,
          0,
        )
        + new TextEncoder().encode(serializeProjectManifest(savePlan.manifest)).byteLength,
      durationMs: (typeof performance !== 'undefined' ? performance.now() : Date.now()) - saveStartedAt,
    },
  }

  console.info('[flow-whiteboard] save-project', {
    ok: true,
    projectId: result.projectId,
    activeBoardId: result.activeBoardId,
    activeBoardPath: result.activeBoardPath,
    manifestPath: result.manifestPath,
    savedBoardCount: result.savedBoardCount,
    assetWarningCount: result.warnings.length,
    ...result.performance,
  })

  return result
}

export class RevisionConflictError extends Error {
  readonly expectedRevision: number
  readonly actualRevision: number

  constructor(expectedRevision: number, actualRevision: number) {
    super(`Project revision conflict: expected ${expectedRevision}, found ${actualRevision}`)
    this.name = 'RevisionConflictError'
    this.expectedRevision = expectedRevision
    this.actualRevision = actualRevision
  }
}

function assertExpectedRevision(expectedRevision: number, actualRevision: number) {
  if (expectedRevision !== actualRevision) {
    throw new RevisionConflictError(expectedRevision, actualRevision)
  }
}

function getHostResultFailureMessage(result: { status: string; message?: string; error?: { message?: string } }) {
  return result.status === 'cancelled'
    ? (result.message ?? 'Operation was cancelled')
    : (result.error?.message ?? result.status)
}

async function ensureHostProjectDirectories(
  host: DesktopHost,
  projectRoot: ProjectRootToken,
) {
  const directories = [
    WHITEBOARD_BOARDS_DIRECTORY,
    WHITEBOARD_ASSETS_DIRECTORY,
    joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_IMAGE_ASSETS_DIRECTORY),
    joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_VIDEO_ASSETS_DIRECTORY),
  ]

  for (const directory of directories) {
    const result = await host.createDirectory(projectRoot, directory)

    if (result.status !== 'success') {
      throw Object.assign(new Error(getHostResultFailureMessage(result)), {
        code: result.status === 'cancelled' ? 'cancelled' : result.error.code,
        path: result.status === 'cancelled' ? directory : (result.error.path ?? directory),
      })
    }
  }
}

async function readHostManifestFromPath(
  host: DesktopHost,
  projectRoot: ProjectRootToken,
  manifestPath: string,
) {
  const rawText = await readHostTextFileOptional(host, projectRoot, manifestPath)

  if (!rawText) {
    throw new Error(`Project manifest is not readable: ${manifestPath}`)
  }

  const manifest = parseProjectManifestContent(rawText)

  if (!manifest) {
    throw new Error(`Project manifest format is invalid: ${manifestPath}`)
  }

  return manifest
}

export async function saveCurrentProjectToHost(options: SaveCurrentHostProjectOptions): Promise<SaveProjectResult> {
  return withProjectSaveLock(`host:${options.projectId}`, () => saveCurrentProjectToHostUnlocked(options))
}

async function saveCurrentProjectToHostUnlocked(options: SaveCurrentHostProjectOptions): Promise<SaveProjectResult> {
  const saveStartedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
  try {
    assertRevisionTransition(options.expectedPreviousRevision, options.revision)
  } catch (error) {
    return createFailure('invalid-revision', error)
  }
  const warnings = [...(options.warnings ?? [])]
  const perfLogger = options.perfLogger
  // Structure-only saves are valid, including deletion of the final board.
  const activeDocument = options.activeDocument
    ?? options.allDocuments.find(document => document.id === options.activeBoardId)
    ?? options.allDocuments[0]
    ?? null

  if (!options.projectRoot) {
    return createFailure('resolve-project-directory', new Error('Project root is not available'))
  }

  const projectRoot = options.projectRoot
  const host = options.host
  const writeTextFilesAtomicCas = host.writeTextFilesAtomicCas?.bind(host)

  try {
    await measureSaveStage(
      perfLogger,
      'resolve-project-directory',
      () => ensureHostProjectDirectories(host, projectRoot),
    )
  } catch (error) {
    const failure = createFailure('resolve-project-directory', error)
    console.info('[flow-whiteboard] save-project-host', failure)
    return failure
  }

  let previousManifest: WhiteboardProjectManifest | null = options.projectManifest ?? null
  let previousManifestPath: string | undefined = options.manifestPath

  try {
    await measureSaveStage(
      perfLogger,
      'read-previous-manifest',
      async () => {
        previousManifestPath = previousManifestPath ?? await findHostProjectManifestPath({
          host,
          projectRoot,
          allowFallbackCreatePath: true,
        })
        const rawManifest = await readHostTextFileOptional(host, projectRoot, previousManifestPath)
        if (rawManifest === null) {
          previousManifest = null
          return
        }
        previousManifest = parseProjectManifestContent(rawManifest)
        if (!previousManifest) {
          throw new Error(`Project manifest format is invalid: ${previousManifestPath}`)
        }
      },
    )
  } catch (error) {
    const failure = createFailure('read-current-revision', error, previousManifestPath)
    console.info('[flow-whiteboard] save-project-host', failure)
    return failure
  }

  try {
    assertExpectedRevision(options.expectedPreviousRevision, previousManifest?.revision ?? 0)
  } catch (error) {
    const failure = createFailure('revision-conflict', error, previousManifestPath)
    console.info('[flow-whiteboard] save-project-host', failure)
    return failure
  }

  let savePlan: ReturnType<typeof buildSavePlan>
  try {
    savePlan = measureSaveStageSync(
      perfLogger,
      'build-save-plan',
      () => buildSavePlan({
        projectId: options.projectId,
        projectTitle: options.projectTitle,
        activeBoardId: options.activeBoardId,
        activeDocument,
        allDocuments: options.allDocuments,
        folders: options.folders,
        boardSummaries: options.boardSummaries,
        boardPathMap: options.boardPathMap,
        previousManifest,
        dirtyBoardIds: options.dirtyBoardIds,
        forceAllBoards: options.saveKind === 'full-copy',
        revision: options.revision,
      }),
      {
        boardCount: options.allDocuments.length,
      },
    )
  } catch (error) {
    const failure = createFailure('resolve-active-board-path', error)
    console.info('[flow-whiteboard] save-project-host', failure)
    return failure
  }

  let assetWriteSummary = {
    stagedAssetCount: 0,
    writtenAssetCount: 0,
    skippedExistingAssetCount: 0,
    bytesWritten: 0,
  }
  const hasAssetWrites = options.saveKind === 'full-copy'
    || (options.imageAssets?.length ?? 0) > 0
    || (options.videoAssets?.length ?? 0) > 0
    || (options.binaryAssets?.length ?? 0) > 0

  if (hasAssetWrites) {
    try {
      assetWriteSummary = await measureSaveStage(
        perfLogger,
        'writeProjectAssets',
        () => writeHostProjectAssets({
          host,
          projectRoot,
          imageAssets: options.imageAssets ?? [],
          videoAssets: options.videoAssets ?? [],
          binaryAssets: options.binaryAssets ?? [],
          mode: 'merge',
          perfLogger,
        }),
        {
          imageCount: options.imageAssets?.length ?? 0,
          videoCount: options.videoAssets?.length ?? 0,
        },
      )
    } catch (error) {
      const partial = createPartial(
        'write-assets',
        error,
        warnings,
        joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_ASSET_INDEX_FILENAME),
      )
      console.info('[flow-whiteboard] save-project-host', partial)
      return partial
    }
  } else {
    perfLogger?.skip('writeProjectAssets', {
      reason: 'no-staged-assets',
      imageCount: 0,
      videoCount: 0,
    })
  }

  const activeBoardWrite = savePlan.boardWrites.find(({ document }) => document.id === activeDocument?.id)

  if (activeBoardWrite && !writeTextFilesAtomicCas) {
    try {
      await measureSaveStage(
        perfLogger,
        'write-active-board',
        () => writeHostBoardDocumentFile(host, projectRoot, activeBoardWrite.path, activeBoardWrite.document),
        {
          path: activeBoardWrite.path,
          nodeCount: activeDocument?.nodes.length ?? 0,
          edgeCount: activeDocument?.edges.length ?? 0,
        },
      )
    } catch (error) {
      const failure = createFailure('write-active-board', error, activeBoardWrite.path)
      console.info('[flow-whiteboard] save-project-host', failure)
      return failure
    }
  } else {
    perfLogger?.skip('write-active-board', {
      reason: writeTextFilesAtomicCas ? 'deferred-to-host-cas-batch' : 'active-board-not-dirty',
      path: savePlan.activeBoardPath,
    })
  }

  if (activeBoardWrite && !writeTextFilesAtomicCas) {
    try {
      await measureSaveStage(
        perfLogger,
        'verify-active-board',
        async () => {
          const verifiedDocument = await readHostBoardDocumentFile(host, projectRoot, activeBoardWrite.path)
          if (getBoardDocumentStableSignature(verifiedDocument) !== getBoardDocumentStableSignature(activeBoardWrite.document)) {
            throw new Error('readback signature mismatch')
          }
        },
        {
          path: activeBoardWrite.path,
        },
      )
    } catch (error) {
      const failure = createFailure('verify-active-board', error, activeBoardWrite.path)
      console.info('[flow-whiteboard] save-project-host', failure)
      return failure
    }
  } else {
    perfLogger?.skip('verify-active-board', {
      reason: writeTextFilesAtomicCas ? 'deferred-to-host-cas-batch' : 'active-board-not-written',
      path: savePlan.activeBoardPath,
    })
  }

  try {
    const otherBoardWrites = savePlan.boardWrites.filter(({ document }) => document.id !== activeDocument?.id)
    if (writeTextFilesAtomicCas) {
      perfLogger?.skip('write-other-boards', {
        reason: 'deferred-to-host-cas-batch',
        boardCount: otherBoardWrites.length,
      })
    } else {
      await measureSaveStage(
        perfLogger,
        'write-other-boards',
        async () => {
          for (const { path, document } of otherBoardWrites) {
            await writeHostBoardDocumentFile(host, projectRoot, path, document)
          }
        },
        {
          boardCount: otherBoardWrites.length,
        },
      )
    }
  } catch (error) {
    const failure = createFailure('write-other-boards', error)
    console.info('[flow-whiteboard] save-project-host', failure)
    return failure
  }

  let manifestPath: string
  try {
    const keepPreferredManifest = previousManifest?.title === savePlan.manifest.title
      && previousManifestPath?.endsWith(WHITEBOARD_PROJECT_ENTRY_EXTENSION)
    manifestPath = keepPreferredManifest && previousManifestPath
      ? previousManifestPath
      : buildHostProjectEntryFileName(savePlan.manifest.title)

    if (writeTextFilesAtomicCas) {
      await measureSaveStage(
        perfLogger,
        'write-manifest',
        async () => {
          const result = await writeTextFilesAtomicCas(
            projectRoot,
            manifestPath,
            options.expectedPreviousRevision,
            [
              ...savePlan.boardWrites.map(({ path, document }) => ({
                relativePath: path,
                contents: serializeBoardDocumentFile(document),
              })),
              {
                relativePath: manifestPath,
                contents: serializeProjectManifest(savePlan.manifest),
              },
            ],
          )
          if (result.status !== 'success') {
            const error = new Error(getHostResultFailureMessage(result)) as Error & { code?: string; path?: string }
            error.code = 'error' in result ? result.error.code : result.status
            error.path = 'error' in result ? result.error.path : undefined
            throw error
          }
        },
        {
          preferredFileName: previousManifestPath,
          nextFileName: manifestPath,
          boardCount: savePlan.boardWrites.length,
          expectedPreviousRevision: options.expectedPreviousRevision,
        },
      )
    } else {
      manifestPath = await measureSaveStage(
        perfLogger,
        'write-manifest',
        () => writeHostProjectEntryFile({
          host,
          projectRoot,
          manifest: savePlan.manifest,
          preferredFileName: previousManifestPath,
          shouldKeepPreferredFileName: previousManifest?.title === savePlan.manifest.title,
        }),
        {
          preferredFileName: previousManifestPath,
          nextFileName: buildHostProjectEntryFileName(savePlan.manifest.title),
        },
      )
    }
  } catch (error) {
    const errorCode = error && typeof error === 'object' && 'code' in error
      ? (error as { code?: unknown }).code
      : undefined
    const errorPath = error && typeof error === 'object' && 'path' in error
      ? (error as { path?: unknown }).path
      : undefined
    const stage: SaveProjectStage = errorCode === 'revision-conflict'
      ? 'revision-conflict'
      : errorCode === 'invalid-revision'
        ? 'invalid-revision'
      : errorCode === 'read-current-revision'
        ? 'read-current-revision'
        : errorCode === 'recovery-required'
          ? 'recovery-required'
          : errorCode === 'project-lock-exists'
            ? 'project-locked'
          : errorCode === 'prepare-transaction'
            ? 'prepare-transaction'
            : errorCode === 'stage-boards'
              ? 'stage-boards'
              : errorCode === 'commit-boards'
                ? 'commit-boards'
                : errorCode === 'commit-manifest'
                  ? 'commit-manifest'
                  : errorCode === 'cleanup-transaction'
                    ? 'cleanup-transaction'
        : errorPath === activeBoardWrite?.path
          ? 'write-active-board'
          : typeof errorPath === 'string' && savePlan.boardWrites.some(({ path }) => path === errorPath)
            ? 'write-other-boards'
            : 'write-manifest'
    const failurePath = typeof errorPath === 'string' ? errorPath : previousManifestPath
    const failure = createFailure(stage, error, failurePath)
    console.info('[flow-whiteboard] save-project-host', failure)
    return failure
  }

  try {
    await measureSaveStage(
      perfLogger,
      'readback-project',
      async () => {
        const manifestReadback = await readHostManifestFromPath(host, projectRoot, manifestPath)
        const manifestBoardPath = activeDocument
          ? normalizePath(manifestReadback.boards.find((board) => board.id === activeDocument.id)?.path)
          : ''

        if (manifestReadback.id !== savePlan.manifest.id || manifestBoardPath !== savePlan.activeBoardPath) {
          throw new Error('manifest readback does not reference active board path')
        }

        if (activeBoardWrite) {
          const verifiedDocument = await readHostBoardDocumentFile(host, projectRoot, activeBoardWrite.path)
          if (getBoardDocumentStableSignature(verifiedDocument) !== getBoardDocumentStableSignature(activeBoardWrite.document)) {
            throw new Error('active board changed after manifest write')
          }
        }
      },
      {
        path: savePlan.activeBoardPath,
      },
    )
  } catch (error) {
    const failure = createFailure('readback-project', error, savePlan.activeBoardPath)
    console.info('[flow-whiteboard] save-project-host', failure)
    return failure
  }

  const result: SaveProjectSuccess = {
    ok: true,
    status: 'success',
    errors: [],
    projectId: savePlan.manifest.id,
    projectTitle: savePlan.manifest.title,
    activeBoardId: activeDocument?.id ?? '',
    activeBoardPath: savePlan.activeBoardPath,
    manifestPath,
    savedBoardCount: savePlan.boardWrites.length,
    warnings,
    manifest: savePlan.manifest,
    manifestHandle: null as unknown as FileSystemFileHandle,
    boardPathMap: savePlan.boardPathMap,
    documents: savePlan.documents,
    savedBoardIds: savePlan.boardWrites.map((write) => write.document.id),
    performance: {
      dirtyBoardCount: options.saveKind === 'full-copy'
        ? savePlan.manifest.boards.length
        : new Set(options.dirtyBoardIds ?? []).size,
      writtenBoardCount: savePlan.boardWrites.length,
      stagedAssetCount: assetWriteSummary.stagedAssetCount,
      writtenAssetCount: assetWriteSummary.writtenAssetCount,
      skippedExistingAssetCount: assetWriteSummary.skippedExistingAssetCount,
      bytesWritten: assetWriteSummary.bytesWritten
        + savePlan.boardWrites.reduce(
          (total, write) => total + new TextEncoder().encode(serializeBoardDocumentFile(write.document)).byteLength,
          0,
        )
        + new TextEncoder().encode(serializeProjectManifest(savePlan.manifest)).byteLength,
      durationMs: (typeof performance !== 'undefined' ? performance.now() : Date.now()) - saveStartedAt,
    },
  }

  console.info('[flow-whiteboard] save-project-host', {
    ok: true,
    projectId: result.projectId,
    activeBoardId: result.activeBoardId,
    activeBoardPath: result.activeBoardPath,
    manifestPath: result.manifestPath,
    savedBoardCount: result.savedBoardCount,
    assetWarningCount: result.warnings.length,
    ...result.performance,
  })

  return result
}
