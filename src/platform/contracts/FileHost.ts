import type { HostResult, ProjectRootToken } from './HostResult'

export type SelectDirectoryResult = HostResult<{
  projectRoot: ProjectRootToken
  name: string
  entryFileNames?: string[]
}>

export type ReadTextResult = HostResult<{
  contents: string
}>

export type ReadBinaryResult = HostResult<{
  contents: Uint8Array
}>

export type WriteResult = HostResult<{
  bytesWritten?: number
}>

export type AtomicTextWrite = {
  relativePath: string
  contents: string
}

export interface FileHost {
  selectProjectDirectory(): Promise<SelectDirectoryResult>

  readTextFile(projectRoot: ProjectRootToken, relativePath: string): Promise<ReadTextResult>

  readBinaryFile(projectRoot: ProjectRootToken, relativePath: string): Promise<ReadBinaryResult>

  writeTextFileAtomic(
    projectRoot: ProjectRootToken,
    relativePath: string,
    contents: string,
  ): Promise<WriteResult>

  /**
   * Atomically checks the persisted project revision and commits a group of
   * same-project text writes while holding the host's project write lock.
   * Implementations without a process-wide project lock may omit this method.
   */
  writeTextFilesAtomicCas?(
    projectRoot: ProjectRootToken,
    manifestRelativePath: string,
    expectedPreviousRevision: number,
    writes: AtomicTextWrite[],
  ): Promise<WriteResult>

  writeBinaryFileAtomic(
    projectRoot: ProjectRootToken,
    relativePath: string,
    contents: Uint8Array,
  ): Promise<WriteResult>

  createDirectory(projectRoot: ProjectRootToken, relativePath: string): Promise<HostResult>

  pathExists(projectRoot: ProjectRootToken, relativePath: string): Promise<boolean>

  removePath(projectRoot: ProjectRootToken, relativePath: string): Promise<HostResult>

  revealInFileManager(projectRoot: ProjectRootToken, relativePath?: string): Promise<HostResult>
}
