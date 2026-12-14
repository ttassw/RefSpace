import type {
  OpenProjectDirectoryOptions,
  OpenProjectResult,
} from './browserProjectDirectorySafety'
import type { LoadedProjectDirectory } from './projectDirectoryStorage'
import {
  getRecentProjectDirectoryHandle,
  setRecentProjectDirectoryHandle,
  type RecentProjectDirectoryHandleReadResult,
  type RecentProjectDirectoryHandleWriteResult,
} from './localFileHandleStorage'

export type ProjectDirectoryBindingStatus =
  | 'checking'
  | 'linked'
  | 'permission-required'
  | 'permission-denied'
  | 'missing'
  | 'project-id-mismatch'
  | 'board-id-mismatch'
  | 'invalid-handle'
  | 'storage-error'
  | 'restore-timeout'
  | 'invalid-project'

export const DEFAULT_LEGACY_PROJECT_ID = 'role-flow-project'

export type ProjectDirectoryBindingAction =
  | 'save'
  | 'reauthorize'
  | 'relink'
  | 'choose-save-location'
  | 'none'

export function getProjectDirectoryBindingPresentation(status: ProjectDirectoryBindingStatus) {
  switch (status) {
    case 'linked':
      return { action: 'save' as const, actionLabel: '保存', statusLabel: '已关联' }
    case 'permission-required':
      return { action: 'reauthorize' as const, actionLabel: '重新授权原项目目录', statusLabel: '需要重新授权' }
    case 'permission-denied':
      return { action: 'relink' as const, actionLabel: '重新选择项目目录', statusLabel: '需要重新选择目录' }
    case 'missing':
      return { action: 'choose-save-location' as const, actionLabel: '选择保存位置', statusLabel: '未关联项目目录' }
    case 'storage-error':
      return { action: 'none' as const, actionLabel: '目录绑定读取失败', statusLabel: '目录绑定读取失败' }
    case 'restore-timeout':
      return { action: 'relink' as const, actionLabel: '重新关联项目目录', statusLabel: '目录检查超时，请检查共享连接' }
    case 'project-id-mismatch':
    case 'board-id-mismatch':
      return { action: 'choose-save-location' as const, actionLabel: '选择其他保存目录', statusLabel: '尚未关联项目目录' }
    case 'invalid-handle':
      return { action: 'relink' as const, actionLabel: '重新选择项目目录', statusLabel: '需要重新选择目录' }
    case 'invalid-project':
      return { action: 'choose-save-location' as const, actionLabel: '选择其他保存目录', statusLabel: '尚未关联项目目录' }
    case 'checking':
      return { action: 'none' as const, actionLabel: '正在检查目录绑定', statusLabel: '正在检查目录绑定' }
  }
}

type DirectoryPermissionHandle = FileSystemDirectoryHandle & {
  queryPermission?: (descriptor: { mode: 'readwrite' }) => Promise<PermissionState>
  requestPermission?: (descriptor: { mode: 'readwrite' }) => Promise<PermissionState>
}

type IterableDirectoryHandle = FileSystemDirectoryHandle & {
  entries?: () => AsyncIterableIterator<[string, FileSystemHandle]>
}

export type ProjectDirectoryOpen = (
  handle: FileSystemDirectoryHandle,
  options?: Pick<OpenProjectDirectoryOptions, 'expectedProjectId' | 'expectedFlowId'>,
) => Promise<OpenProjectResult>

export type ProjectDirectoryPickerResult =
  | { status: 'selected'; handle: FileSystemDirectoryHandle }
  | { status: 'cancelled' }
  | { status: 'failed'; error: unknown }

export type ProjectDirectoryWritePermissionResult =
  | { status: 'granted' }
  | { status: 'permission-denied' }
  | { status: 'cancelled' }
  | { status: 'invalid-handle'; error?: unknown }

export async function requestProjectDirectoryWritePermission(
  handle: FileSystemDirectoryHandle,
): Promise<ProjectDirectoryWritePermissionResult> {
  if (!isUsableDirectoryHandle(handle)) {
    return { status: 'invalid-handle' }
  }

  const permissionHandle = handle as DirectoryPermissionHandle
  if (
    typeof permissionHandle.queryPermission !== 'function' ||
    typeof permissionHandle.requestPermission !== 'function'
  ) {
    return { status: 'invalid-handle' }
  }

  try {
    const currentPermission = await permissionHandle.queryPermission({ mode: 'readwrite' })
    if (currentPermission === 'granted') {
      return { status: 'granted' }
    }

    const requestedPermission = await permissionHandle.requestPermission({ mode: 'readwrite' })
    return requestedPermission === 'granted'
      ? { status: 'granted' }
      : { status: 'permission-denied' }
  } catch (error) {
    return isAbortError(error)
      ? { status: 'cancelled' }
      : { status: 'invalid-handle', error }
  }
}

export async function registerProjectDirectoryBinding<T>(options: {
  projectId: string
  handle: FileSystemDirectoryHandle
  storeHandle?: (
    projectId: string,
    handle: FileSystemDirectoryHandle,
  ) => Promise<RecentProjectDirectoryHandleWriteResult>
  registerRecent: () => T | Promise<T>
}) {
  const storeHandle = options.storeHandle ?? setRecentProjectDirectoryHandle
  const handleRegistration = await storeHandle(options.projectId, options.handle)
  const recentRegistration = await options.registerRecent()
  return {
    handleRegistration,
    recentRegistration,
  }
}

type BindingResultDetails = {
  message?: string
  error?: unknown
  handle?: FileSystemDirectoryHandle
  expectedProjectId?: string
  actualProjectId?: string
  expectedFlowId?: string
  cancelled?: boolean
}

export type LinkedProjectDirectoryBindingResult = BindingResultDetails & {
  status: 'linked'
  handle: FileSystemDirectoryHandle
  project: LoadedProjectDirectory
}

export type UnlinkedProjectDirectoryBindingResult = BindingResultDetails & {
  status: Exclude<ProjectDirectoryBindingStatus, 'linked'>
  project?: never
}

export type ProjectDirectoryBindingResult =
  | LinkedProjectDirectoryBindingResult
  | UnlinkedProjectDirectoryBindingResult

export type ProjectDirectoryBindingMismatch = {
  status: 'project-id-mismatch' | 'board-id-mismatch'
  expectedProjectId?: string
  actualProjectId?: string
  manifestProjectId?: string
  snapshotProjectId?: string
  expectedFlowId?: string
}

export function isUsableDirectoryHandle(handle: unknown): handle is FileSystemDirectoryHandle {
  if (!handle || typeof handle !== 'object') {
    return false
  }

  const candidate = handle as Partial<FileSystemDirectoryHandle>
  return candidate.kind === 'directory'
    && typeof candidate.name === 'string'
    && typeof candidate.getDirectoryHandle === 'function'
    && typeof candidate.getFileHandle === 'function'
}

export async function isDirectoryHandleEmpty(handle: FileSystemDirectoryHandle) {
  if (!isUsableDirectoryHandle(handle)) {
    return false
  }

  const iterableHandle = handle as IterableDirectoryHandle
  if (typeof iterableHandle.entries !== 'function') {
    return false
  }

  const firstEntry = await iterableHandle.entries().next()
  return firstEntry.done === true
}

export function formatProjectDirectoryBindingMismatchMessage(
  mismatch: ProjectDirectoryBindingMismatch,
) {
  if (mismatch.status === 'board-id-mismatch') {
    const boardLabel = mismatch.expectedFlowId?.trim() || '当前白板'
    return `项目目录不匹配：目录项目中不存在当前白板“${boardLabel}”。当前旧项目未被覆盖。`
  }

  if (
    mismatch.manifestProjectId &&
    mismatch.snapshotProjectId &&
    mismatch.manifestProjectId !== mismatch.snapshotProjectId
  ) {
    return `项目目录不匹配：manifest 项目 ID“${mismatch.manifestProjectId}”与目录快照项目 ID“${mismatch.snapshotProjectId}”不一致。当前旧项目未被覆盖。`
  }

  const expectedLabel = mismatch.expectedProjectId?.trim() || '当前项目'
  const actualLabel = mismatch.actualProjectId?.trim() || '未知项目'
  return `项目目录不匹配：当前项目 ID“${expectedLabel}”，目录项目 ID“${actualLabel}”。当前旧项目未被覆盖。`
}

function invalidHandleResult(
  handle: unknown,
  error?: unknown,
): UnlinkedProjectDirectoryBindingResult {
  return {
    status: 'invalid-handle',
    handle: isUsableDirectoryHandle(handle) ? handle : undefined,
    error,
    message: '项目目录句柄不可用，请重新选择项目目录。',
  }
}

function invalidProjectResult(
  openResult: Exclude<OpenProjectResult, { status: 'success' }>,
  handle: FileSystemDirectoryHandle,
): UnlinkedProjectDirectoryBindingResult {
  if (openResult.status === 'permission-denied') {
    return {
      status: 'permission-denied',
      handle,
      message: '项目目录权限已被拒绝，请重新选择项目目录。',
    }
  }

  const message = 'errors' in openResult
    ? openResult.errors.map((error) => error.message).filter(Boolean).join('\n')
    : openResult.status === 'not-a-project'
      ? '所选目录不是有效的 Flow Whiteboard 项目。'
      : openResult.status === 'incomplete-creation'
        ? '所选项目目录创建不完整。'
        : openResult.status === 'migration-required'
          ? `所选项目目录需要迁移后才能打开：${openResult.version}`
          : openResult.status === 'newer-version'
            ? `所选项目目录版本过新：${openResult.version}`
            : openResult.status === 'cancelled'
              ? '已取消打开项目目录。'
              : '项目目录验证失败。'

  return {
    status: 'invalid-project',
    handle,
    message: message || '项目目录验证失败。',
    cancelled: openResult.status === 'cancelled',
  }
}

function projectContainsFlow(project: LoadedProjectDirectory, flowId: string) {
  const snapshotContainsFlow = project.snapshot.boards.some((board) =>
    board.document.id === flowId || board.summary.id === flowId,
  )
  const manifestContainsFlow = project.manifest.boards.some((board) => board.id === flowId)
  return snapshotContainsFlow && manifestContainsFlow
}

export async function validateProjectDirectoryBinding(options: {
  handle: FileSystemDirectoryHandle
  expectedProjectId?: string
  expectedFlowId?: string
  openProjectDirectory: ProjectDirectoryOpen
}): Promise<ProjectDirectoryBindingResult> {
  const { handle, expectedProjectId, expectedFlowId, openProjectDirectory } = options

  if (!isUsableDirectoryHandle(handle)) {
    return invalidHandleResult(handle)
  }

  let openResult: OpenProjectResult
  try {
    openResult = await openProjectDirectory(handle, {
      expectedProjectId,
      expectedFlowId,
    })
  } catch (error) {
    return {
      status: 'invalid-project',
      handle,
      error,
      message: error instanceof Error ? error.message : '项目目录验证失败。',
    }
  }

  if (openResult.status === 'project-id-mismatch') {
    const message = formatProjectDirectoryBindingMismatchMessage({
      status: 'project-id-mismatch',
      expectedProjectId: openResult.expectedProjectId,
      actualProjectId: openResult.actualProjectId,
    })
    return {
      status: 'project-id-mismatch',
      handle,
      expectedProjectId: openResult.expectedProjectId,
      actualProjectId: openResult.actualProjectId,
      expectedFlowId,
      message,
    }
  }

  if (openResult.status === 'board-id-mismatch') {
    const message = formatProjectDirectoryBindingMismatchMessage({
      status: 'board-id-mismatch',
      expectedProjectId,
      actualProjectId: openResult.actualProjectId,
      expectedFlowId: openResult.expectedFlowId,
    })
    return {
      status: 'board-id-mismatch',
      handle,
      expectedProjectId,
      actualProjectId: openResult.actualProjectId,
      expectedFlowId: openResult.expectedFlowId,
      message,
    }
  }

  if (openResult.status !== 'success') {
    return invalidProjectResult(openResult, handle)
  }

  const project = openResult.project
  const manifestProjectId = project.manifest.id
  const snapshotProjectId = project.snapshot.id

  if (manifestProjectId !== snapshotProjectId) {
    const message = formatProjectDirectoryBindingMismatchMessage({
      status: 'project-id-mismatch',
      manifestProjectId,
      snapshotProjectId,
    })
    return {
      status: 'project-id-mismatch',
      handle,
      expectedProjectId,
      actualProjectId: snapshotProjectId,
      expectedFlowId,
      message,
    }
  }

  if (expectedProjectId && snapshotProjectId !== expectedProjectId) {
    const message = formatProjectDirectoryBindingMismatchMessage({
      status: 'project-id-mismatch',
      expectedProjectId,
      actualProjectId: snapshotProjectId,
    })
    return {
      status: 'project-id-mismatch',
      handle,
      expectedProjectId,
      actualProjectId: snapshotProjectId,
      expectedFlowId,
      message,
    }
  }

  if (expectedFlowId && !projectContainsFlow(project, expectedFlowId)) {
    const message = formatProjectDirectoryBindingMismatchMessage({
      status: 'board-id-mismatch',
      expectedProjectId,
      actualProjectId: snapshotProjectId,
      expectedFlowId,
    })
    return {
      status: 'board-id-mismatch',
      handle,
      expectedProjectId,
      actualProjectId: snapshotProjectId,
      expectedFlowId,
      message,
    }
  }

  return {
    status: 'linked',
    handle,
    project,
  }
}

export async function restoreProjectDirectoryBinding(options: {
  projectId: string
  flowId?: string
  readHandle?: (projectId: string) => Promise<RecentProjectDirectoryHandleReadResult>
  openProjectDirectory: ProjectDirectoryOpen
}): Promise<ProjectDirectoryBindingResult> {
  const controller = new AbortController()
  let stage = '读取浏览器中的目录记录'
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<ProjectDirectoryBindingResult>((resolve) => {
    timer = setTimeout(() => {
      controller.abort()
      resolve({
        status: 'restore-timeout',
        message: `${stage}超时。请确认共享目录可访问，再点击“重新关联项目目录”。当前编辑内容仍保留在页面中，尚未确认保存成功。`,
      })
    }, 15_000)
  })
  try {
    return await Promise.race([
      restoreStoredProjectDirectoryBinding(options, controller.signal, (nextStage) => { stage = nextStage }),
      timeout,
    ])
  } finally {
    clearTimeout(timer)
  }
}

async function restoreStoredProjectDirectoryBinding(
  options: {
    projectId: string
    flowId?: string
    readHandle?: (projectId: string) => Promise<RecentProjectDirectoryHandleReadResult>
    openProjectDirectory: ProjectDirectoryOpen
  },
  signal: AbortSignal,
  onStage: (stage: string) => void,
): Promise<ProjectDirectoryBindingResult> {
  const readHandle = options.readHandle ?? getRecentProjectDirectoryHandle
  let storedHandle: RecentProjectDirectoryHandleReadResult

  try {
    storedHandle = await readHandle(options.projectId)
  } catch (error) {
    return {
      status: 'storage-error',
      error,
      message: '目录绑定读取失败，请稍后重试。',
    }
  }

  if (signal.aborted) return { status: 'restore-timeout' }

  if (storedHandle.status === 'missing') {
    return {
      status: 'missing',
      message: '尚未关联项目目录。',
    }
  }

  if (storedHandle.status === 'invalid-handle') {
    return invalidHandleResult(undefined, 'error' in storedHandle ? storedHandle.error : undefined)
  }

  if (storedHandle.status === 'storage-error') {
    return {
      status: 'storage-error',
      error: storedHandle.error,
      message: '目录绑定读取失败，请稍后重试。',
    }
  }

  const handle = storedHandle.handle
  if (!isUsableDirectoryHandle(handle)) {
    return invalidHandleResult(handle)
  }

  const permissionHandle = handle as DirectoryPermissionHandle
  if (typeof permissionHandle.queryPermission !== 'function') {
    return invalidHandleResult(handle)
  }

  let permission: PermissionState
  try {
    onStage('检查目录读写权限')
    permission = await permissionHandle.queryPermission({ mode: 'readwrite' })
  } catch (error) {
    return invalidHandleResult(handle, error)
  }

  if (signal.aborted) return { status: 'restore-timeout' }

  if (permission === 'prompt') {
    return {
      status: 'permission-required',
      handle,
      message: '需要重新授权原项目目录。',
    }
  }

  if (permission === 'denied') {
    return {
      status: 'permission-denied',
      handle,
      message: '项目目录权限已被拒绝，请重新选择项目目录。',
    }
  }

  if (permission !== 'granted') {
    return invalidHandleResult(handle)
  }

  if (options.projectId === DEFAULT_LEGACY_PROJECT_ID) {
    return {
      status: 'project-id-mismatch',
      handle,
      expectedProjectId: options.projectId,
      actualProjectId: options.projectId,
      expectedFlowId: options.flowId,
      message: '当前旧项目使用默认 ID“role-flow-project”，该 ID 可能被多个旧项目共享，不能据此自动恢复目录绑定。当前旧项目未被覆盖，请主动重新关联项目目录或选择保存位置。',
    }
  }

  onStage('读取项目目录')
  return validateProjectDirectoryBinding({
    handle,
    expectedProjectId: options.projectId,
    openProjectDirectory: options.openProjectDirectory,
  })
}

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === 'AbortError'
}

export async function pickProjectDirectory(
  picker: () => Promise<FileSystemDirectoryHandle>,
): Promise<ProjectDirectoryPickerResult> {
  try {
    return {
      status: 'selected',
      handle: await picker(),
    }
  } catch (error) {
    return isAbortError(error)
      ? { status: 'cancelled' }
      : { status: 'failed', error }
  }
}

export async function reauthorizeProjectDirectoryBinding(options: {
  handle: FileSystemDirectoryHandle
  projectId?: string
  flowId?: string
  openProjectDirectory: ProjectDirectoryOpen
}): Promise<ProjectDirectoryBindingResult> {
  const { handle } = options
  if (!isUsableDirectoryHandle(handle)) {
    return invalidHandleResult(handle)
  }

  const permissionHandle = handle as DirectoryPermissionHandle
  if (typeof permissionHandle.requestPermission !== 'function') {
    return invalidHandleResult(handle)
  }

  let permission: PermissionState
  try {
    permission = await permissionHandle.requestPermission({ mode: 'readwrite' })
  } catch (error) {
    if (isAbortError(error)) {
      return {
        status: 'permission-required',
        handle,
        cancelled: true,
        message: '已取消目录授权，当前旧项目未被覆盖。',
      }
    }

    return invalidHandleResult(handle, error)
  }

  if (permission === 'prompt') {
    return {
      status: 'permission-required',
      handle,
      message: '需要重新授权原项目目录。',
    }
  }

  if (permission === 'denied') {
    return {
      status: 'permission-denied',
      handle,
      message: '项目目录权限已被拒绝，请重新选择项目目录。',
    }
  }

  if (permission !== 'granted') {
    return invalidHandleResult(handle)
  }

  return validateProjectDirectoryBinding({
    handle,
    expectedProjectId: options.projectId,
    expectedFlowId: options.flowId,
    openProjectDirectory: options.openProjectDirectory,
  })
}
