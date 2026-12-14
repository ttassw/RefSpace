import type { DesktopHost } from '../contracts/DesktopHost'
import type {
  ReadBinaryResult,
  ReadTextResult,
  SelectDirectoryResult,
  WriteResult,
} from '../contracts/FileHost'
import type { HostResult, ProjectRootToken } from '../contracts/HostResult'
import { createHostFailed } from '../contracts/HostResult'

type DirectoryHandleWithEntries = FileSystemDirectoryHandle & {
  entries?: () => AsyncIterableIterator<[string, FileSystemHandle]>
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>
}

type FilePickerWindow = Window & {
  showDirectoryPicker?: (options?: Record<string, unknown>) => Promise<FileSystemDirectoryHandle>
}

function normalizeRelativePath(relativePath: string) {
  return relativePath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '')
}

function getPathSegments(relativePath: string) {
  const normalized = normalizeRelativePath(relativePath)

  if (!normalized) {
    return []
  }

  const segments = normalized.split('/').filter(Boolean)

  if (segments.some((segment) => segment === '.' || segment === '..')) {
    throw new Error('Relative path cannot contain . or .. segments.')
  }

  return segments
}

function createToken() {
  return `browser-root-${crypto.randomUUID()}`
}

async function getDirectoryAt(root: FileSystemDirectoryHandle, segments: string[], create = false) {
  let directory = root

  for (const segment of segments) {
    directory = await directory.getDirectoryHandle(segment, { create })
  }

  return directory
}

async function getFileHandle(root: FileSystemDirectoryHandle, relativePath: string, create = false) {
  const segments = getPathSegments(relativePath)
  const fileName = segments.at(-1)

  if (!fileName) {
    throw new Error('File path is required.')
  }

  const directory = await getDirectoryAt(root, segments.slice(0, -1), create)
  return directory.getFileHandle(fileName, { create })
}

export class BrowserDesktopHost implements DesktopHost {
  readonly runtime = 'browser' as const

  private roots = new Map<ProjectRootToken, FileSystemDirectoryHandle>()

  getDirectoryHandle(projectRoot: ProjectRootToken) {
    return this.roots.get(projectRoot) ?? null
  }

  registerDirectoryHandle(handle: FileSystemDirectoryHandle) {
    const token = createToken()
    this.roots.set(token, handle)
    return token
  }

  async selectProjectDirectory(): Promise<SelectDirectoryResult> {
    const pickerWindow = window as FilePickerWindow

    if (!pickerWindow.showDirectoryPicker) {
      return createHostFailed('unsupported', 'Current browser does not support directory selection.')
    }

    try {
      const handle = await pickerWindow.showDirectoryPicker({ mode: 'readwrite' })
      const projectRoot = this.registerDirectoryHandle(handle)
      const entryFileNames: string[] = []
      const entries = (handle as DirectoryHandleWithEntries).entries

      if (entries) {
        for await (const [name, child] of entries.call(handle)) {
          if (child.kind === 'file') {
            entryFileNames.push(name)
          }
        }
      }

      return {
        status: 'success',
        projectRoot,
        name: handle.name,
        entryFileNames,
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return {
          status: 'cancelled',
          message: 'Directory selection was cancelled.',
        }
      }

      return createHostFailed('select-directory-failed', error instanceof Error ? error.message : 'Directory selection failed.')
    }
  }

  async readTextFile(projectRoot: ProjectRootToken, relativePath: string): Promise<ReadTextResult> {
    const root = this.getDirectoryHandle(projectRoot)

    if (!root) {
      return createHostFailed('unknown-project-root', 'Project root is not available.', relativePath)
    }

    try {
      const file = await (await getFileHandle(root, relativePath)).getFile()
      return {
        status: 'success',
        contents: await file.text(),
      }
    } catch (error) {
      return createHostFailed('read-text-failed', error instanceof Error ? error.message : 'Unable to read text file.', relativePath)
    }
  }

  async readBinaryFile(projectRoot: ProjectRootToken, relativePath: string): Promise<ReadBinaryResult> {
    const root = this.getDirectoryHandle(projectRoot)

    if (!root) {
      return createHostFailed('unknown-project-root', 'Project root is not available.', relativePath)
    }

    try {
      const file = await (await getFileHandle(root, relativePath)).getFile()
      return {
        status: 'success',
        contents: new Uint8Array(await file.arrayBuffer()),
      }
    } catch (error) {
      return createHostFailed('read-binary-failed', error instanceof Error ? error.message : 'Unable to read binary file.', relativePath)
    }
  }

  async writeTextFileAtomic(projectRoot: ProjectRootToken, relativePath: string, contents: string): Promise<WriteResult> {
    return this.writeBlob(projectRoot, relativePath, new Blob([contents], { type: 'text/plain;charset=utf-8' }))
  }

  async writeBinaryFileAtomic(projectRoot: ProjectRootToken, relativePath: string, contents: Uint8Array): Promise<WriteResult> {
    const bytes = new Uint8Array(contents.byteLength)
    bytes.set(contents)
    return this.writeBlob(projectRoot, relativePath, new Blob([bytes.buffer]))
  }

  async createDirectory(projectRoot: ProjectRootToken, relativePath: string): Promise<HostResult> {
    const root = this.getDirectoryHandle(projectRoot)

    if (!root) {
      return createHostFailed('unknown-project-root', 'Project root is not available.', relativePath)
    }

    try {
      await getDirectoryAt(root, getPathSegments(relativePath), true)
      return { status: 'success' }
    } catch (error) {
      return createHostFailed('create-directory-failed', error instanceof Error ? error.message : 'Unable to create directory.', relativePath)
    }
  }

  async pathExists(projectRoot: ProjectRootToken, relativePath: string) {
    const root = this.getDirectoryHandle(projectRoot)

    if (!root) {
      return false
    }

    try {
      const segments = getPathSegments(relativePath)
      const name = segments.at(-1)
      const directory = await getDirectoryAt(root, segments.slice(0, -1))

      if (!name) {
        return true
      }

      try {
        await directory.getFileHandle(name)
        return true
      } catch {
        await directory.getDirectoryHandle(name)
        return true
      }
    } catch {
      return false
    }
  }

  async removePath(projectRoot: ProjectRootToken, relativePath: string): Promise<HostResult> {
    const root = this.getDirectoryHandle(projectRoot)

    if (!root) {
      return createHostFailed('unknown-project-root', 'Project root is not available.', relativePath)
    }

    try {
      const segments = getPathSegments(relativePath)
      const name = segments.at(-1)

      if (!name) {
        return createHostFailed('invalid-path', 'Cannot remove the project root.', relativePath)
      }

      const directory = await getDirectoryAt(root, segments.slice(0, -1))
      await (directory as DirectoryHandleWithEntries).removeEntry(name, { recursive: true })
      return { status: 'success' }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotFoundError') {
        return { status: 'success' }
      }

      return createHostFailed('remove-path-failed', error instanceof Error ? error.message : 'Unable to remove path.', relativePath)
    }
  }

  async revealInFileManager(): Promise<HostResult> {
    return createHostFailed('unsupported', 'Browser runtime cannot reveal files in the system file manager.')
  }

  private async writeBlob(projectRoot: ProjectRootToken, relativePath: string, contents: Blob): Promise<WriteResult> {
    const root = this.getDirectoryHandle(projectRoot)

    if (!root) {
      return createHostFailed('unknown-project-root', 'Project root is not available.', relativePath)
    }

    try {
      const fileHandle = await getFileHandle(root, relativePath, true)
      const writable = await fileHandle.createWritable()
      await writable.write(contents)
      await writable.close()

      return {
        status: 'success',
        bytesWritten: contents.size,
      }
    } catch (error) {
      return createHostFailed('write-file-failed', error instanceof Error ? error.message : 'Unable to write file.', relativePath)
    }
  }
}
