import {
  saveCurrentProject,
  type SaveCurrentProjectOptions,
  type SaveProjectResult,
} from './projectPersistenceService'

export type ProjectPersistenceAdapter<TRoot, TSaveOptions, TSaveResult> = {
  readonly platform: 'web' | 'tauri'
  save(root: TRoot, options: TSaveOptions): Promise<TSaveResult>
}

export type WebProjectSaveOptions = Omit<SaveCurrentProjectOptions, 'directoryHandle'>

export function createWebProjectPersistenceAdapter(
  save: typeof saveCurrentProject = saveCurrentProject,
): ProjectPersistenceAdapter<FileSystemDirectoryHandle, WebProjectSaveOptions, SaveProjectResult> {
  return {
    platform: 'web',
    save(directoryHandle, options) {
      return save({
        ...options,
        directoryHandle,
      })
    },
  }
}

/**
 * Tauri persistence is intentionally paused. The generic adapter contract is
 * retained so a future desktop adapter can reuse the same project/save model
 * without entering the current Web runtime path.
 */
export type PausedTauriProjectPersistenceAdapter<TRoot, TSaveOptions, TSaveResult> =
  ProjectPersistenceAdapter<TRoot, TSaveOptions, TSaveResult> & {
    readonly maintenanceStatus: 'paused'
  }
