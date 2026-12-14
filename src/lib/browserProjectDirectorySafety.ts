import { nanoid } from 'nanoid'
import type { StoredFlowDocument, StoredFlowProjectSnapshot, StoredFlowSummary } from './flowStorage'
import {
  joinRelativePath,
  readBoardDocumentFile,
  readTextFile,
  writeBoardDocumentFile,
  writeTextFile,
} from './boardFileStorage'
import {
  WHITEBOARD_ASSET_INDEX_FILENAME,
  WHITEBOARD_ASSETS_DIRECTORY,
  WHITEBOARD_BOARDS_DIRECTORY,
  WHITEBOARD_PROJECT_ENTRY_EXTENSION,
  WHITEBOARD_PROJECT_FORMAT,
  WHITEBOARD_PROJECT_MANIFEST_FILENAME,
  WHITEBOARD_PROJECT_SCHEMA_VERSION,
  createEmptyProjectManifest,
  serializeProjectManifest,
  type WhiteboardProjectManifest,
} from './projectManifestStorage'
import {
  loadProjectFromDirectory,
  recoverProjectSaveTransaction,
  type LoadedProjectDirectory,
} from './projectDirectoryStorage'
import { ProjectRecoveryRequiredError, PROJECT_SAVE_TRANSACTION_FILENAME } from './projectPersistenceRecovery'
import { MAX_SAFE_PROJECT_REVISION } from './projectPersistenceRecovery'

export const FLOWBOARD_CREATING_FILENAME = '.flowboard-creating.json'
const supportedProjectVersion = 1
const maxProjectNameLength = 120
const assetIndexFormat = 'whiteboard-assets-v1'

type DirectoryPermissionState = 'granted' | 'prompt' | 'denied' | 'unavailable'
type FlowFileSystemPermissionMode = 'read' | 'readwrite'
type FlowFileSystemHandlePermissionDescriptor = { mode: FlowFileSystemPermissionMode }

export type ProjectError = {
  code: string
  message: string
}

export type ProjectValidationError = ProjectError & {
  path?: string
}

export type ProjectPathConflict = {
  path: string
  kind: 'file' | 'directory' | 'manifest' | 'boards' | 'assets' | 'non-empty-directory' | 'empty-directory'
  message: string
}

export type CreateProjectResult =
  | {
      status: 'success'
      projectId: string
      directoryHandle: FileSystemDirectoryHandle
      project: LoadedProjectDirectory
    }
  | { status: 'cancelled' }
  | { status: 'conflict'; conflicts: ProjectPathConflict[] }
  | { status: 'permission-denied' }
  | { status: 'failed'; errors: ProjectError[] }

export type OpenProjectResult =
  | { status: 'success'; project: LoadedProjectDirectory }
  | { status: 'cancelled' }
  | { status: 'not-a-project' }
  | { status: 'project-id-mismatch'; expectedProjectId: string; actualProjectId: string }
  | { status: 'board-id-mismatch'; expectedFlowId: string; actualProjectId: string }
  | { status: 'invalid'; errors: ProjectValidationError[] }
  | { status: 'incomplete-creation' }
  | { status: 'migration-required'; version: string }
  | { status: 'newer-version'; version: string }
  | { status: 'permission-denied' }
  | { status: 'failed'; errors: ProjectError[] }

export type OpenProjectDirectoryOptions = {
  skipPermissionCheck?: boolean
  expectedProjectId?: string
  expectedFlowId?: string
  assetScope?: 'all' | 'active-board' | 'none'
  onRecoveryRequired?: (error: ProjectRecoveryRequiredError) => Promise<'restore-base' | 'complete-target' | null>
}

export type ProjectNameValidationResult =
  | { ok: true; value: string }
  | { ok: false; errors: ProjectValidationError[] }

type DirectoryHandleWithEntries = FileSystemDirectoryHandle & {
  entries(): AsyncIterableIterator<[string, FileSystemHandle]>
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>
  queryPermission?: (descriptor?: FlowFileSystemHandlePermissionDescriptor) => Promise<PermissionState>
  requestPermission?: (descriptor?: FlowFileSystemHandlePermissionDescriptor) => Promise<PermissionState>
}

type FileHandleWithPermission = FileSystemFileHandle & {
  queryPermission?: (descriptor?: FlowFileSystemHandlePermissionDescriptor) => Promise<PermissionState>
  requestPermission?: (descriptor?: FlowFileSystemHandlePermissionDescriptor) => Promise<PermissionState>
}

type CreatingMarker = {
  format: 'flow-whiteboard-creating'
  instanceId: string
  createdAt: string
  expectedProjectName: string
}

const windowsReservedNames = new Set([
  'con',
  'prn',
  'aux',
  'nul',
  'com1',
  'com2',
  'com3',
  'com4',
  'com5',
  'com6',
  'com7',
  'com8',
  'com9',
  'lpt1',
  'lpt2',
  'lpt3',
  'lpt4',
  'lpt5',
  'lpt6',
  'lpt7',
  'lpt8',
  'lpt9',
])

function projectError(code: string, message: string, path?: string): ProjectValidationError {
  return path ? { code, message, path } : { code, message }
}

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === 'AbortError'
}

function isNotFoundError(error: unknown) {
  return error instanceof DOMException && error.name === 'NotFoundError'
}

function isTypeMismatchError(error: unknown) {
  return error instanceof DOMException && error.name === 'TypeMismatchError'
}

export function validateProjectDirectoryName(input: string): ProjectNameValidationResult {
  const errors: ProjectValidationError[] = []
  const value = input.trim()

  if (input.length === 0) {
    errors.push(projectError('empty', 'Project name is required.'))
  }

  if (value.length === 0) {
    errors.push(projectError('blank', 'Project name cannot be only spaces.'))
  }

  if (value === '.' || value === '..') {
    errors.push(projectError('dot-name', 'Project name cannot be . or ...'))
  }

  if (/[/\\]/.test(value)) {
    errors.push(projectError('path-separator', 'Project name cannot contain path separators.'))
  }

  if (value.includes('\0')) {
    errors.push(projectError('nul', 'Project name cannot contain NUL characters.'))
  }

  const windowsBaseName = value.split('.')[0]?.toLowerCase() ?? ''

  if (windowsReservedNames.has(windowsBaseName)) {
    errors.push(projectError('windows-reserved-name', 'Project name cannot use a Windows reserved name.'))
  }

  if (/[. ]$/.test(input)) {
    errors.push(projectError('trailing-dot-or-space', 'Project name cannot end with a dot or space.'))
  }

  if (Array.from(value).length > maxProjectNameLength) {
    errors.push(projectError('too-long', `Project name must be ${maxProjectNameLength} characters or fewer.`))
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, value }
}

async function requestDirectoryPermission(
  handle: FileSystemDirectoryHandle | FileSystemFileHandle,
  mode: FlowFileSystemPermissionMode,
): Promise<DirectoryPermissionState> {
  const permissionHandle = handle as DirectoryHandleWithEntries | FileHandleWithPermission

  if (!permissionHandle.queryPermission || !permissionHandle.requestPermission) {
    return 'unavailable'
  }

  const descriptor = { mode }
  const currentState = await permissionHandle.queryPermission(descriptor)

  if (currentState === 'granted' || currentState === 'denied') {
    return currentState
  }

  return permissionHandle.requestPermission(descriptor)
}

async function isDirectoryEmpty(directoryHandle: FileSystemDirectoryHandle) {
  for await (const _entry of (directoryHandle as DirectoryHandleWithEntries).entries()) {
    return false
  }

  return true
}

async function getOptionalFileHandle(directoryHandle: FileSystemDirectoryHandle, name: string) {
  try {
    return await directoryHandle.getFileHandle(name)
  } catch (error) {
    if (isNotFoundError(error) || isTypeMismatchError(error)) {
      return null
    }

    throw error
  }
}

async function getOptionalDirectoryHandle(directoryHandle: FileSystemDirectoryHandle, name: string) {
  try {
    return await directoryHandle.getDirectoryHandle(name)
  } catch (error) {
    if (isNotFoundError(error) || isTypeMismatchError(error)) {
      return null
    }

    throw error
  }
}

async function getExistingChildKind(parentHandle: FileSystemDirectoryHandle, name: string) {
  try {
    return {
      kind: 'directory' as const,
      handle: await parentHandle.getDirectoryHandle(name),
    }
  } catch (directoryError) {
    if (!isNotFoundError(directoryError) && !isTypeMismatchError(directoryError)) {
      throw directoryError
    }
  }

  try {
    return {
      kind: 'file' as const,
      handle: await parentHandle.getFileHandle(name),
    }
  } catch (fileError) {
    if (!isNotFoundError(fileError) && !isTypeMismatchError(fileError)) {
      throw fileError
    }
  }

  return null
}

function isUnsafeRelativePath(value: unknown) {
  if (typeof value !== 'string') {
    return true
  }

  const trimmed = value.trim()
  let decoded = trimmed

  try {
    decoded = decodeURIComponent(trimmed)
  } catch {
    decoded = trimmed
  }
  const lowerTrimmed = trimmed.toLowerCase()
  const lowerDecoded = decoded.toLowerCase()

  if (
    !trimmed ||
    trimmed.includes('\0') ||
    trimmed.includes('\\') ||
    trimmed.includes('..') ||
    decoded.includes('..') ||
    lowerTrimmed.startsWith('file:') ||
    lowerDecoded.startsWith('file:')
  ) {
    return true
  }

  if (/^[a-zA-Z]:/.test(trimmed) || /^[a-zA-Z]:/.test(decoded) || /^[/\\]/.test(trimmed) || /^[/\\]/.test(decoded)) {
    return true
  }

  try {
    const url = new URL(trimmed)
    return url.protocol === 'file:'
  } catch {
    return false
  }
}

function collectAbsolutePathStrings(value: unknown, pathSegments: string[] = []): ProjectValidationError[] {
  if (typeof value === 'string') {
    return isUnsafeRelativePath(value) && (/^[a-zA-Z]:[\\/]/.test(value) || value.startsWith('/') || value.startsWith('file://'))
      ? [projectError('absolute-path', 'Manifest must not contain platform absolute paths.', pathSegments.join('.'))]
      : []
  }

  if (!value || typeof value !== 'object') {
    return []
  }

  return Object.entries(value as Record<string, unknown>).flatMap(([key, nextValue]) =>
    collectAbsolutePathStrings(nextValue, [...pathSegments, key]),
  )
}

function validateProjectId(projectId: unknown) {
  return typeof projectId === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(projectId)
}

async function readJsonFile(handle: FileSystemFileHandle) {
  const file = await handle.getFile()
  return JSON.parse(await file.text()) as unknown
}

async function findStrictManifestHandle(directoryHandle: FileSystemDirectoryHandle) {
  const fixedManifestHandle = await getOptionalFileHandle(directoryHandle, WHITEBOARD_PROJECT_MANIFEST_FILENAME)

  if (fixedManifestHandle) {
    try {
      await readJsonFile(fixedManifestHandle)
      return fixedManifestHandle
    } catch {
      // Older migrated projects can contain an empty fixed-name entry next to the
      // real named .flowboard-project file. Keep looking for a readable entry.
    }
  }

  const projectEntryFiles: FileSystemFileHandle[] = []

  for await (const [entryName, handle] of (directoryHandle as DirectoryHandleWithEntries).entries()) {
    if (handle.kind === 'file' && entryName.toLowerCase().endsWith(WHITEBOARD_PROJECT_ENTRY_EXTENSION)) {
      projectEntryFiles.push(handle as FileSystemFileHandle)
    }
  }

  const sortedEntryFiles = projectEntryFiles.sort((left, right) => left.name.localeCompare(right.name))

  for (const entryFile of sortedEntryFiles) {
    try {
      await readJsonFile(entryFile)
      return entryFile
    } catch {
      // Keep looking for another readable project entry file.
    }
  }

  return fixedManifestHandle ?? sortedEntryFiles[0] ?? null
}

async function validateAssetIndex(directoryHandle: FileSystemDirectoryHandle) {
  const errors: ProjectValidationError[] = []
  const assetIndexHandle = await getOptionalFileHandle(
    await directoryHandle.getDirectoryHandle(WHITEBOARD_ASSETS_DIRECTORY),
    WHITEBOARD_ASSET_INDEX_FILENAME,
  )

  if (!assetIndexHandle) {
    return errors
  }

  try {
    const assetIndex = await readJsonFile(assetIndexHandle) as {
      images?: Array<{ variants?: Record<string, unknown> }>
      videos?: Array<{ dataPath?: unknown; posterPath?: unknown }>
      files?: Array<{ relativePath?: unknown }>
    }

    for (const [imageIndex, image] of (assetIndex.images ?? []).entries()) {
      for (const [variant, variantPath] of Object.entries(image.variants ?? {})) {
        if (isUnsafeRelativePath(variantPath)) {
          errors.push(projectError('unsafe-asset-path', 'Asset path must be relative and stay inside the project.', `assets.images.${imageIndex}.${variant}`))
        }
      }
    }

    for (const [videoIndex, video] of (assetIndex.videos ?? []).entries()) {
      if (isUnsafeRelativePath(video.dataPath)) {
        errors.push(projectError('unsafe-asset-path', 'Video asset path must be relative.', `assets.videos.${videoIndex}.dataPath`))
      }

      if (video.posterPath !== undefined && isUnsafeRelativePath(video.posterPath)) {
        errors.push(projectError('unsafe-asset-path', 'Video poster path must be relative.', `assets.videos.${videoIndex}.posterPath`))
      }
    }

    for (const [fileIndex, file] of (assetIndex.files ?? []).entries()) {
      if (isUnsafeRelativePath(file.relativePath)) {
        errors.push(projectError('unsafe-asset-path', 'Binary asset path must be relative.', `assets.files.${fileIndex}.relativePath`))
      }
    }
  } catch {
    errors.push(projectError('invalid-asset-index', 'Asset index JSON is invalid.', `${WHITEBOARD_ASSETS_DIRECTORY}/${WHITEBOARD_ASSET_INDEX_FILENAME}`))
  }

  return errors
}

async function validateStrictProjectDirectory(
  directoryHandle: FileSystemDirectoryHandle,
  options: Pick<OpenProjectDirectoryOptions, 'expectedProjectId' | 'expectedFlowId' | 'assetScope'> = {},
): Promise<OpenProjectResult> {
  const creatingHandle = await getOptionalFileHandle(directoryHandle, FLOWBOARD_CREATING_FILENAME)

  if (creatingHandle) {
    return { status: 'incomplete-creation' }
  }

  try {
    await directoryHandle.getDirectoryHandle(WHITEBOARD_PROJECT_MANIFEST_FILENAME)
    return {
      status: 'invalid',
      errors: [projectError('manifest-not-file', 'Project manifest path must be a file.', WHITEBOARD_PROJECT_MANIFEST_FILENAME)],
    }
  } catch (error) {
    if (!isNotFoundError(error) && !isTypeMismatchError(error)) {
      throw error
    }
  }

  const manifestHandle = await findStrictManifestHandle(directoryHandle)

  if (!manifestHandle) {
    return { status: 'not-a-project' }
  }

  let rawManifest: unknown

  try {
    rawManifest = await readJsonFile(manifestHandle)
  } catch {
    return {
      status: 'invalid',
      errors: [projectError('manifest-json', 'Project manifest JSON is damaged.', manifestHandle.name)],
    }
  }

  const manifestRecord = rawManifest as Partial<WhiteboardProjectManifest> & {
    projectId?: unknown
    assets?: { indexPath?: unknown }
  }
  const errors: ProjectValidationError[] = []

  if (manifestRecord.format !== WHITEBOARD_PROJECT_FORMAT) {
    return {
      status: 'invalid',
      errors: [projectError('manifest-format', 'Project manifest format is not supported.', manifestHandle.name)],
    }
  }

  if (typeof manifestRecord.version !== 'number') {
    errors.push(projectError('manifest-version', 'Project manifest version is invalid.', 'version'))
  } else if (manifestRecord.version < supportedProjectVersion) {
    return { status: 'migration-required', version: String(manifestRecord.version) }
  } else if (manifestRecord.version > supportedProjectVersion) {
    return { status: 'newer-version', version: String(manifestRecord.version) }
  }

  if (!Number.isInteger(manifestRecord.schemaVersion)) {
    errors.push(projectError('manifest-schema-version', 'Project manifest schemaVersion is invalid.', 'schemaVersion'))
  } else if (manifestRecord.schemaVersion !== WHITEBOARD_PROJECT_SCHEMA_VERSION) {
    errors.push(projectError(
      'manifest-schema-version-unsupported',
      `Project manifest schemaVersion ${manifestRecord.schemaVersion} is not supported.`,
      'schemaVersion',
    ))
  }

  if (
    !Number.isSafeInteger(manifestRecord.revision) ||
    Number(manifestRecord.revision) < 0 ||
    Number(manifestRecord.revision) > MAX_SAFE_PROJECT_REVISION
  ) {
    errors.push(projectError('manifest-revision', 'Project manifest revision is invalid.', 'revision'))
  }

  const projectId = manifestRecord.projectId ?? manifestRecord.id

  if (!validateProjectId(projectId)) {
    errors.push(projectError('project-id', 'Project id is invalid.', 'projectId'))
  }

  if (!Array.isArray(manifestRecord.boards)) {
    errors.push(projectError('boards-invalid', 'Project manifest boards must be an array.', 'boards'))
  }

  if (errors.length > 0) {
    return { status: 'invalid', errors }
  }

  const validatedProjectId = projectId as string
  if (options.expectedProjectId && validatedProjectId !== options.expectedProjectId) {
    return {
      status: 'project-id-mismatch',
      expectedProjectId: options.expectedProjectId,
      actualProjectId: validatedProjectId,
    }

  }

  if (
    options.expectedFlowId &&
    !(manifestRecord.boards as Array<{ id?: unknown }>).some((board) => board?.id === options.expectedFlowId)
  ) {
    return {
      status: 'board-id-mismatch',
      expectedFlowId: options.expectedFlowId,
      actualProjectId: validatedProjectId,
    }
  }

  if (((manifestRecord.boards?.length ?? 0) > 0 || manifestRecord.lastBoardPath !== undefined)
    && isUnsafeRelativePath(manifestRecord.lastBoardPath)) {
    errors.push(projectError('unsafe-board-path', 'Last board path must be relative.', 'lastBoardPath'))
  }

  if (manifestRecord.boards?.length === 0
    && (manifestRecord.lastBoardId !== undefined || manifestRecord.lastBoardPath !== undefined)) {
    errors.push(projectError('empty-project-active-board', 'An empty project cannot reference an active board.', 'lastBoardId'))
  }

  for (const [index, board] of (manifestRecord.boards ?? []).entries()) {
    if (
      board.revision !== undefined &&
      (!Number.isSafeInteger(board.revision) || Number(board.revision) < 0 || Number(board.revision) > MAX_SAFE_PROJECT_REVISION)
    ) {
      errors.push(projectError('board-revision', 'Manifest board revision is invalid.', `boards.${index}.revision`))
      continue
    }
    if (isUnsafeRelativePath(board.path)) {
      errors.push(projectError('unsafe-board-path', 'Board path must be relative and stay inside the project.', `boards.${index}.path`))
      continue
    }

    try {
      const boardDocument = await readBoardDocumentFile(directoryHandle, board.path)
      if (boardDocument.id !== board.id) {
        errors.push(projectError(
          'board-id-mismatch',
          'Referenced board id does not match the board document.',
          board.path,
        ))
      }
      if (board.revision !== undefined && boardDocument.revision !== board.revision) {
        errors.push(projectError(
          'board-revision-mismatch',
          'Referenced board revision does not match the committed manifest metadata.',
          board.path,
        ))
      }
    } catch {
      errors.push(projectError('missing-board', 'Referenced board file is missing or damaged.', board.path))
    }
  }

  if (manifestRecord.assets?.indexPath !== undefined && isUnsafeRelativePath(manifestRecord.assets.indexPath)) {
    errors.push(projectError('unsafe-asset-path', 'Asset index path must be relative.', 'assets.indexPath'))
  }

  try {
    await directoryHandle.getDirectoryHandle(WHITEBOARD_BOARDS_DIRECTORY)
  } catch {
    errors.push(projectError('missing-boards-directory', 'Project boards directory is missing.', WHITEBOARD_BOARDS_DIRECTORY))
  }

  try {
    await directoryHandle.getDirectoryHandle(WHITEBOARD_ASSETS_DIRECTORY)
    errors.push(...await validateAssetIndex(directoryHandle))
  } catch {
    errors.push(projectError('missing-assets-directory', 'Project assets directory is missing.', WHITEBOARD_ASSETS_DIRECTORY))
  }

  errors.push(...collectAbsolutePathStrings(rawManifest))

  if (errors.length > 0) {
    // A partially committed save intentionally has newer board files than its
    // base manifest. The transaction-aware loader must classify that state;
    // unrelated validation errors and mismatches without evidence stay invalid.
    if (errors.some(error => error.code !== 'board-revision-mismatch')) return { status: 'invalid', errors }
    try {
      await readTextFile(directoryHandle, PROJECT_SAVE_TRANSACTION_FILENAME)
    } catch {
      return { status: 'invalid', errors }
    }
  }

  return {
    status: 'success',
    project: await loadProjectFromDirectory(directoryHandle, { manifestHandle, assetScope: options.assetScope, preferredFlowId: options.expectedFlowId }),
  }
}

export async function openExistingProjectDirectory(
  directoryHandle: FileSystemDirectoryHandle,
  options: OpenProjectDirectoryOptions = {},
): Promise<OpenProjectResult> {
  try {
    const permission = options.skipPermissionCheck
      ? 'granted'
      : await requestDirectoryPermission(directoryHandle, 'read')

    if (permission === 'denied') {
      return { status: 'permission-denied' }
    }

    return await validateStrictProjectDirectory(directoryHandle, options)
  } catch (error) {
    if (isAbortError(error)) {
      return { status: 'cancelled' }
    }

    if (error instanceof ProjectRecoveryRequiredError && error.transaction
      && error.decision.action === 'prompt-recovery' && options.onRecoveryRequired) {
      try {
        const action = await options.onRecoveryRequired(error)
        if (!action) return { status: 'cancelled' }
        await recoverProjectSaveTransaction(directoryHandle, action)
        return await openExistingProjectDirectory(directoryHandle, { ...options, onRecoveryRequired: undefined })
      } catch (recoveryError) {
        return { status: 'failed', errors: [projectError('recovery-failed', recoveryError instanceof Error ? recoveryError.message : 'Project recovery failed.')] }
      }
    }

    return {
      status: 'failed',
      errors: [projectError('open-failed', error instanceof Error ? error.message : 'Project open failed.')],
    }
  }
}

function createInitialManifest(options: {
  projectId: string
  projectTitle: string
  initialDocument: StoredFlowDocument
}) {
  const timestamp = new Date().toISOString()
  const initialBoardPath = joinRelativePath(WHITEBOARD_BOARDS_DIRECTORY, `${options.initialDocument.id}.board.json`)
  const manifest = createEmptyProjectManifest({
    id: options.projectId,
    title: options.projectTitle,
    createdAt: timestamp,
    updatedAt: timestamp,
  })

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

  return { manifest, initialBoardPath }
}

function buildInitialBoardSummary(document: StoredFlowDocument): StoredFlowSummary {
  return {
    id: document.id,
    title: document.title,
    updatedAt: document.updatedAt,
    pinned: false,
    order: 0,
    canvasColor: document.canvasColor,
    nodeCount: document.nodes.length,
    edgeCount: document.edges.length,
    previewNodes: [],
  }
}

function buildCreatedProjectDirectory(options: {
  manifest: WhiteboardProjectManifest
  manifestHandle: FileSystemFileHandle
  initialBoardPath: string
  initialDocument: StoredFlowDocument
}): LoadedProjectDirectory {
  const summary = buildInitialBoardSummary(options.initialDocument)
  const snapshot: StoredFlowProjectSnapshot = {
    id: options.manifest.id,
    title: options.manifest.title,
    updatedAt: options.manifest.updatedAt,
    lastFlowId: options.initialDocument.id,
    folders: [],
    boards: [{
      summary,
      document: options.initialDocument,
    }],
  }

  return {
    manifest: options.manifest,
    snapshot,
    manifestHandle: options.manifestHandle,
    imageAssets: [],
    videoAssets: [],
    boardPathMap: {
      [options.initialDocument.id]: options.initialBoardPath,
    },
  }
}

async function writeCreatingMarker(
  directoryHandle: FileSystemDirectoryHandle,
  marker: CreatingMarker,
) {
  await writeTextFile(directoryHandle, FLOWBOARD_CREATING_FILENAME, JSON.stringify(marker, null, 2))
}

export async function createProjectInParentDirectory(options: {
  parentDirectoryHandle: FileSystemDirectoryHandle
  projectName: string
  projectId?: string
  initialDocument: StoredFlowDocument
  allowExistingEmptyDirectory?: boolean
}): Promise<CreateProjectResult> {
  try {
    const nameValidation = validateProjectDirectoryName(options.projectName)

    if (!nameValidation.ok) {
      return { status: 'failed', errors: nameValidation.errors }
    }

    const permission = await requestDirectoryPermission(options.parentDirectoryHandle, 'readwrite')

    if (permission === 'denied') {
      return { status: 'permission-denied' }
    }

    const projectName = nameValidation.value
    const existingChild = await getExistingChildKind(options.parentDirectoryHandle, projectName)
    let directoryHandle: FileSystemDirectoryHandle
    let existingDirectoryEmpty = false

    if (existingChild?.kind === 'file') {
      return {
        status: 'conflict',
        conflicts: [{ path: projectName, kind: 'file', message: 'A file with this project name already exists.' }],
      }
    }

    if (existingChild?.kind === 'directory') {
      directoryHandle = existingChild.handle
      existingDirectoryEmpty = await isDirectoryEmpty(directoryHandle)

      if (existingDirectoryEmpty && !options.allowExistingEmptyDirectory) {
        return {
          status: 'conflict',
          conflicts: [{ path: projectName, kind: 'empty-directory', message: 'An empty directory with this name already exists.' }],
        }
      }
    } else {
      directoryHandle = await options.parentDirectoryHandle.getDirectoryHandle(projectName, { create: true })
    }

    const manifestConflict = await getOptionalFileHandle(directoryHandle, WHITEBOARD_PROJECT_MANIFEST_FILENAME)
    const boardsConflict = await getOptionalDirectoryHandle(directoryHandle, WHITEBOARD_BOARDS_DIRECTORY)
    const assetsConflict = await getOptionalDirectoryHandle(directoryHandle, WHITEBOARD_ASSETS_DIRECTORY)
    const conflicts: ProjectPathConflict[] = []

    if (existingChild?.kind === 'directory' && !existingDirectoryEmpty) {
      conflicts.push({ path: projectName, kind: 'non-empty-directory', message: 'A non-empty directory with this name already exists.' })
    }

    if (manifestConflict) {
      conflicts.push({ path: WHITEBOARD_PROJECT_MANIFEST_FILENAME, kind: 'manifest', message: 'Project manifest already exists.' })
    }

    if (boardsConflict) {
      conflicts.push({ path: WHITEBOARD_BOARDS_DIRECTORY, kind: 'boards', message: 'Boards directory already exists.' })
    }

    if (assetsConflict) {
      conflicts.push({ path: WHITEBOARD_ASSETS_DIRECTORY, kind: 'assets', message: 'Assets directory already exists.' })
    }

    if (conflicts.length > 0) {
      return { status: 'conflict', conflicts }
    }

    const projectId = options.projectId ?? `project-${nanoid(8)}`
    const instanceId = `create-${nanoid(12)}`
    const creatingMarker: CreatingMarker = {
      format: 'flow-whiteboard-creating',
      instanceId,
      createdAt: new Date().toISOString(),
      expectedProjectName: projectName,
    }
    const { manifest, initialBoardPath } = createInitialManifest({
      projectId,
      projectTitle: projectName,
      initialDocument: options.initialDocument,
    })

    await writeCreatingMarker(directoryHandle, creatingMarker)
    await directoryHandle.getDirectoryHandle(WHITEBOARD_BOARDS_DIRECTORY, { create: true })
    await directoryHandle.getDirectoryHandle(WHITEBOARD_ASSETS_DIRECTORY, { create: true })
    await writeBoardDocumentFile(directoryHandle, initialBoardPath, options.initialDocument)
    await writeTextFile(
      directoryHandle,
      joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_ASSET_INDEX_FILENAME),
      JSON.stringify({ format: assetIndexFormat, images: [], videos: [] }, null, 2),
    )

    const readbackDocument = await readBoardDocumentFile(directoryHandle, initialBoardPath)

    if (readbackDocument.id !== options.initialDocument.id) {
      return {
        status: 'failed',
        errors: [projectError('readback-failed', 'Project initialization readback failed.')],
      }
    }

    const manifestHandle = await writeTextFile(directoryHandle, WHITEBOARD_PROJECT_MANIFEST_FILENAME, serializeProjectManifest(manifest))
    await (directoryHandle as DirectoryHandleWithEntries).removeEntry(FLOWBOARD_CREATING_FILENAME)

    return {
      status: 'success',
      projectId,
      directoryHandle,
      project: buildCreatedProjectDirectory({
        manifest,
        manifestHandle,
        initialBoardPath,
        initialDocument: options.initialDocument,
      }),
    }
  } catch (error) {
    if (isAbortError(error)) {
      return { status: 'cancelled' }
    }

    return {
      status: 'failed',
      errors: [projectError('create-failed', error instanceof Error ? error.message : 'Project creation failed.')],
    }
  }
}
