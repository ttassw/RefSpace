import type { StoredFlowFolder, StoredFlowSummary } from './flowStorage'
import { MAX_SAFE_PROJECT_REVISION } from './projectPersistenceRecovery'

export const WHITEBOARD_PROJECT_MANIFEST_FILENAME = 'flow-whiteboard.flowboard-project'
export const WHITEBOARD_LEGACY_PROJECT_MANIFEST_FILENAME = '.whiteboard-project.json'
export const WHITEBOARD_PROJECT_ENTRY_EXTENSION = '.flowboard-project'
export const WHITEBOARD_PROJECT_FORMAT = 'flow-whiteboard-project'
export const WHITEBOARD_PROJECT_SCHEMA_VERSION = 1
export const WHITEBOARD_LEGACY_PROJECT_FORMAT = 'whiteboard-project-v1'
export const WHITEBOARD_BOARDS_DIRECTORY = 'boards'
export const WHITEBOARD_ASSETS_DIRECTORY = 'assets'
export const WHITEBOARD_ASSET_INDEX_FILENAME = 'index.json'
export const WHITEBOARD_IMAGE_ASSETS_DIRECTORY = 'images'
export const WHITEBOARD_VIDEO_ASSETS_DIRECTORY = 'videos'
export const WHITEBOARD_FILE_ASSETS_DIRECTORY = 'files'
export const WHITEBOARD_IMAGE_ASSET_BUNDLE_FILENAME = 'image-assets.json'
export const WHITEBOARD_VIDEO_ASSET_BUNDLE_FILENAME = 'video-assets.json'

export type WhiteboardProjectManifestFolder = Pick<StoredFlowFolder, 'id' | 'name' | 'order'> & {
  path: string
}

export type WhiteboardProjectManifestBoard = Pick<
  StoredFlowSummary,
  'id' | 'title' | 'updatedAt' | 'pinned' | 'order' | 'folderId' | 'canvasColor'
> & {
  path: string
  revision?: number
}

export type WhiteboardProjectManifest = {
  format: typeof WHITEBOARD_PROJECT_FORMAT
  version: 1
  schemaVersion: number
  revision: number
  persistenceProtocol?: 'transaction-v1'
  id: string
  title: string
  createdAt: string
  updatedAt: string
  lastBoardId?: string
  lastBoardPath?: string
  folders: WhiteboardProjectManifestFolder[]
  boards: WhiteboardProjectManifestBoard[]
}

function normalizePath(path: string) {
  return path.replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/^\.\//, '').replace(/\/$/, '')
}

function isManifestFolder(value: unknown): value is WhiteboardProjectManifestFolder {
  return !!value &&
    typeof value === 'object' &&
    typeof (value as WhiteboardProjectManifestFolder).id === 'string' &&
    typeof (value as WhiteboardProjectManifestFolder).name === 'string' &&
    typeof (value as WhiteboardProjectManifestFolder).path === 'string'
}

function isManifestBoard(value: unknown): value is WhiteboardProjectManifestBoard {
  return !!value &&
    typeof value === 'object' &&
    typeof (value as WhiteboardProjectManifestBoard).id === 'string' &&
    typeof (value as WhiteboardProjectManifestBoard).title === 'string' &&
    typeof (value as WhiteboardProjectManifestBoard).path === 'string'
}

export function createEmptyProjectManifest(options: {
  id: string
  title: string
  createdAt?: string
  updatedAt?: string
}): WhiteboardProjectManifest {
  const timestamp = options.updatedAt ?? options.createdAt ?? new Date().toISOString()

  return {
    format: WHITEBOARD_PROJECT_FORMAT,
    version: 1,
    schemaVersion: WHITEBOARD_PROJECT_SCHEMA_VERSION,
    revision: 0,
    persistenceProtocol: 'transaction-v1',
    id: options.id.trim() || 'whiteboard-project',
    title: options.title.trim() || '白板项目',
    createdAt: options.createdAt ?? timestamp,
    updatedAt: timestamp,
    folders: [],
    boards: [],
  }
}

export function normalizeProjectManifest(
  manifestLike: unknown,
  fallback?: Partial<Pick<WhiteboardProjectManifest, 'id' | 'title' | 'createdAt' | 'updatedAt'>>,
): WhiteboardProjectManifest {
  const now = fallback?.updatedAt ?? new Date().toISOString()
  const manifest = (manifestLike && typeof manifestLike === 'object' ? manifestLike : {}) as Partial<WhiteboardProjectManifest> & {
    projectId?: string
    version?: number
  }
  const folders = Array.isArray(manifest.folders) ? manifest.folders.filter(isManifestFolder) : []
  const boards = Array.isArray(manifest.boards) ? manifest.boards.filter(isManifestBoard) : []

  return {
    format: WHITEBOARD_PROJECT_FORMAT,
    version: 1,
    schemaVersion: Number.isInteger(manifest.schemaVersion) && Number(manifest.schemaVersion) >= 1
      ? Number(manifest.schemaVersion)
      : WHITEBOARD_PROJECT_SCHEMA_VERSION,
    revision: Number.isSafeInteger(manifest.revision) && Number(manifest.revision) >= 0
      && Number(manifest.revision) <= MAX_SAFE_PROJECT_REVISION
      ? Number(manifest.revision)
      : 0,
    persistenceProtocol: manifest.persistenceProtocol === 'transaction-v1' ? 'transaction-v1' : undefined,
    id: typeof manifest.projectId === 'string' && manifest.projectId.trim().length > 0
      ? manifest.projectId.trim()
      : typeof manifest.id === 'string' && manifest.id.trim().length > 0
        ? manifest.id.trim()
        : (fallback?.id?.trim() || 'whiteboard-project'),
    title: typeof manifest.title === 'string' && manifest.title.trim().length > 0 ? manifest.title.trim() : (fallback?.title?.trim() || '白板项目'),
    createdAt: typeof manifest.createdAt === 'string' && manifest.createdAt.trim().length > 0
      ? manifest.createdAt
      : (fallback?.createdAt ?? now),
    updatedAt: typeof manifest.updatedAt === 'string' && manifest.updatedAt.trim().length > 0
      ? manifest.updatedAt
      : now,
    lastBoardId: typeof manifest.lastBoardId === 'string' && manifest.lastBoardId.trim().length > 0
      ? manifest.lastBoardId.trim()
      : undefined,
    lastBoardPath: typeof manifest.lastBoardPath === 'string' && manifest.lastBoardPath.trim().length > 0
      ? normalizePath(manifest.lastBoardPath)
      : undefined,
    folders: folders
      .map((folder, index) => ({
        id: folder.id.trim() || `folder-${index}`,
        name: folder.name.trim() || `新建文件夹 ${index + 1}`,
        order: Number.isFinite(folder.order) ? Number(folder.order) : index,
        path: normalizePath(folder.path),
      }))
      .sort((left, right) => left.order - right.order || left.name.localeCompare(right.name, 'zh-Hans-CN')),
    boards: boards
      .map((board, index) => ({
        id: board.id.trim() || `flow-${index}`,
        title: board.title.trim() || `新建流程白板 ${index + 1}`,
        updatedAt: typeof board.updatedAt === 'string' && board.updatedAt.trim().length > 0 ? board.updatedAt : now,
        pinned: !!board.pinned,
        order: Number.isFinite(board.order) ? Number(board.order) : index,
        folderId: typeof board.folderId === 'string' && board.folderId.trim().length > 0 ? board.folderId.trim() : undefined,
        canvasColor: typeof board.canvasColor === 'string' ? board.canvasColor : undefined,
        path: normalizePath(board.path),
        revision: Number.isSafeInteger(board.revision) && Number(board.revision) >= 0
          && Number(board.revision) <= MAX_SAFE_PROJECT_REVISION
          ? Number(board.revision)
          : undefined,
      }))
      .sort((left, right) => {
        if (left.pinned !== right.pinned) {
          return left.pinned ? -1 : 1
        }

        if (left.order !== right.order) {
          return left.order - right.order
        }

        return left.title.localeCompare(right.title, 'zh-Hans-CN') || left.id.localeCompare(right.id)
      }),
  }
}

function hasProjectManifestShape(input: unknown) {
  if (!input || typeof input !== 'object') {
    return false
  }

  const candidate = input as { format?: unknown; boards?: unknown; folders?: unknown }
  return (
    candidate.format === WHITEBOARD_PROJECT_FORMAT ||
    candidate.format === WHITEBOARD_LEGACY_PROJECT_FORMAT
  ) &&
    Array.isArray(candidate.boards) &&
    Array.isArray(candidate.folders)
}

export function parseProjectManifestContent(rawText: string) {
  const parsed = JSON.parse(rawText) as unknown
  if (parsed && typeof parsed === 'object') {
    const candidate = parsed as { schemaVersion?: unknown; revision?: unknown }
    if (
      ('schemaVersion' in candidate && (!Number.isInteger(candidate.schemaVersion) || Number(candidate.schemaVersion) < 1))
      || ('revision' in candidate && (!Number.isSafeInteger(candidate.revision)
        || Number(candidate.revision) < 0
        || Number(candidate.revision) > MAX_SAFE_PROJECT_REVISION))
    ) {
      return null
    }
  }
  return hasProjectManifestShape(parsed) ? normalizeProjectManifest(parsed) : null
}

export function serializeProjectManifest(manifest: WhiteboardProjectManifest) {
  const normalized = normalizeProjectManifest(manifest, manifest)

  return JSON.stringify({
    format: WHITEBOARD_PROJECT_FORMAT,
    version: normalized.version,
    schemaVersion: normalized.schemaVersion,
    revision: normalized.revision,
    persistenceProtocol: normalized.persistenceProtocol,
    projectId: normalized.id,
    title: normalized.title,
    createdAt: normalized.createdAt,
    updatedAt: normalized.updatedAt,
    lastBoardId: normalized.lastBoardId,
    lastBoardPath: normalized.lastBoardPath,
    folders: normalized.folders,
    boards: normalized.boards,
    assets: {
      indexPath: `${WHITEBOARD_ASSETS_DIRECTORY}/${WHITEBOARD_ASSET_INDEX_FILENAME}`,
    },
  }, null, 2)
}

export async function readProjectManifestFromHandle(handle: FileSystemFileHandle) {
  const file = await handle.getFile()
  const rawText = await file.text()
  const manifest = parseProjectManifestContent(rawText)

  if (!manifest) {
    throw new Error('项目入口文件格式无效')
  }

  return manifest
}

export async function writeProjectManifestToHandle(
  handle: FileSystemFileHandle,
  manifest: WhiteboardProjectManifest,
) {
  const writable = await handle.createWritable()
  await writable.write(serializeProjectManifest(manifest))
  await writable.close()
}
