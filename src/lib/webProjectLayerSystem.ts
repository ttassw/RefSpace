import {
  createProjectInParentDirectory,
  openExistingProjectDirectory,
  type CreateProjectResult,
  type OpenProjectDirectoryOptions,
  type OpenProjectResult,
} from './browserProjectDirectorySafety'
import {
  saveCurrentProject,
  type SaveCurrentProjectOptions,
  type SaveProjectResult,
} from './projectPersistenceService'
import { saveProjectToDirectory } from './projectDirectoryStorage'
import {
  clearCurrentFlowProjectSnapshot,
  writeCurrentFlowProjectSnapshot,
  type StoredFlowDocument,
  type StoredFlowProjectSnapshot,
} from './flowStorage'
import type { StoredFlowFolder, StoredFlowSummary } from './flowStorage'
import type { StoredImageAssetRecord } from './imageAssetStorage'
import type { PortableVideoAssetRecord } from './videoAssetStorage'
import {
  webRuntimeKernel,
  type WebRuntimeKernel,
} from '../runtime/webRuntimeKernel'
import {
  createWebProjectPersistenceAdapter,
  type ProjectPersistenceAdapter,
  type WebProjectSaveOptions,
} from './projectPersistenceAdapter'

export type ProjectLayerDependencies = {
  readProjectDirectory: typeof openExistingProjectDirectory
  createProjectDirectory: typeof createProjectInParentDirectory
  saveCurrentProject: typeof saveCurrentProject
  saveProjectToDirectory: typeof saveProjectToDirectory
  writeRecoverySnapshot: typeof writeCurrentFlowProjectSnapshot
  clearRecoverySnapshot: typeof clearCurrentFlowProjectSnapshot
  runtimeKernel: WebRuntimeKernel
}

const defaultDependencies: ProjectLayerDependencies = {
  readProjectDirectory: openExistingProjectDirectory,
  createProjectDirectory: createProjectInParentDirectory,
  saveCurrentProject,
  saveProjectToDirectory,
  writeRecoverySnapshot: writeCurrentFlowProjectSnapshot,
  clearRecoverySnapshot: clearCurrentFlowProjectSnapshot,
  runtimeKernel: webRuntimeKernel,
}

export function createWebProjectLayerSystem(
  dependencies: Partial<ProjectLayerDependencies> = {},
) {
  const deps = {
    ...defaultDependencies,
    ...dependencies,
  }
  const webPersistenceAdapter: ProjectPersistenceAdapter<
    FileSystemDirectoryHandle,
    WebProjectSaveOptions,
    SaveProjectResult
  > = createWebProjectPersistenceAdapter(deps.saveCurrentProject)

  return {
    read: {
      openProjectDirectory(
        directoryHandle: FileSystemDirectoryHandle,
        options?: OpenProjectDirectoryOptions,
      ): Promise<OpenProjectResult> {
        return deps.readProjectDirectory(directoryHandle, options)
      },
    },
    init: {
      createProjectInParentDirectory(options: Parameters<typeof createProjectInParentDirectory>[0]): Promise<CreateProjectResult> {
        return deps.createProjectDirectory(options)
      },
    },
    recovery: {
      persistBrowserRecoverySnapshot(options: {
        currentDocument?: StoredFlowDocument | null
        snapshot: StoredFlowProjectSnapshot
      }) {
        if (!deps.writeRecoverySnapshot(options.snapshot)) {
          throw new Error('浏览器恢复副本写入失败')
        }
        deps.runtimeKernel.dispatchRuntimeAction({
          type: 'SYNC_CACHE',
          documents: options.currentDocument ? [options.currentDocument] : [],
          snapshot: options.snapshot,
        })
        return true
      },
      clearBrowserRecoverySnapshot(projectId: string) {
        return deps.clearRecoverySnapshot(projectId)
      },
    },
    write: {
      saveCurrentProject(options: SaveCurrentProjectOptions): Promise<SaveProjectResult> {
        if (!options.directoryHandle) {
          return deps.saveCurrentProject(options)
        }
        const { directoryHandle, ...saveOptions } = options
        return webPersistenceAdapter.save(directoryHandle, saveOptions)
      },
      saveProjectToDirectory(options: {
        directoryHandle: FileSystemDirectoryHandle
        projectId: string
        projectTitle: string
        lastBoardId?: string
        folders: StoredFlowFolder[]
        boardSummaries: StoredFlowSummary[]
        documents: StoredFlowDocument[]
        imageAssets?: StoredImageAssetRecord[]
        videoAssets?: PortableVideoAssetRecord[]
      }) {
        return deps.saveProjectToDirectory(options)
      },
    },
  }
}

export type WebProjectLayerSystem = ReturnType<typeof createWebProjectLayerSystem>
