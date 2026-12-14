import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'

export type NodeFileSystemFaults = {
  failWrite?: (path: string) => boolean
  failRename?: (path: string) => boolean
  writeDelayMs?: number
  onRead?: (path: string, bytes: number) => void
  onWrite?: (path: string, bytes: number) => void
  onRemove?: (path: string) => void
}

function toBytes(value: FileSystemWriteChunkType): Promise<Uint8Array> | Uint8Array {
  if (typeof value === 'string') {
    return new TextEncoder().encode(value)
  }
  if (value instanceof Blob) {
    return value.arrayBuffer().then((buffer) => new Uint8Array(buffer))
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value)
  }
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  }
  throw new Error('Unsupported test write payload')
}

class NodeFileHandle {
  readonly kind = 'file' as const
  readonly path: string
  readonly name: string
  private readonly faults: NodeFileSystemFaults

  constructor(
    path: string,
    name: string,
    faults: NodeFileSystemFaults,
  ) {
    this.path = path
    this.name = name
    this.faults = faults
  }

  async getFile() {
    const bytes = await readFile(this.path)
    this.faults.onRead?.(this.path, bytes.byteLength)
    const metadata = await stat(this.path)
    const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
    return new File([arrayBuffer], this.name, { lastModified: metadata.mtimeMs })
  }

  async createWritable() {
    let pending: Uint8Array<ArrayBufferLike> = new Uint8Array()
    const targetPath = this.path
    const faults = this.faults

    return {
      write: async (value: FileSystemWriteChunkType) => {
        if (faults.failWrite?.(targetPath)) {
          throw new Error(`Injected write failure: ${targetPath}`)
        }
        pending = await toBytes(value)
      },
      close: async () => {
        if (faults.writeDelayMs) {
          await new Promise((resolve) => setTimeout(resolve, faults.writeDelayMs))
        }
        await mkdir(join(targetPath, '..'), { recursive: true })
        const tempPath = `${targetPath}.flow-e2e-${crypto.randomUUID()}.tmp`
        await writeFile(tempPath, pending)
        if (faults.failRename?.(targetPath)) {
          await rm(tempPath, { force: true })
          throw new Error(`Injected rename failure: ${targetPath}`)
        }
        await rename(tempPath, targetPath)
        faults.onWrite?.(targetPath, pending.byteLength)
      },
      abort: async () => undefined,
    } as FileSystemWritableFileStream
  }
}

export class NodeDirectoryHandle {
  readonly kind = 'directory' as const
  readonly name: string
  readonly path: string
  private readonly faults: NodeFileSystemFaults

  constructor(
    path: string,
    faults: NodeFileSystemFaults = {},
  ) {
    this.path = path
    this.faults = faults
    this.name = basename(path)
  }

  async getDirectoryHandle(name: string, options?: FileSystemGetDirectoryOptions) {
    const childPath = join(this.path, name)
    if (options?.create) {
      await mkdir(childPath, { recursive: true })
    } else {
      let metadata
      try {
        metadata = await stat(childPath)
      } catch {
        throw new DOMException('Directory not found', 'NotFoundError')
      }
      if (!metadata.isDirectory()) {
        throw new DOMException('Not a directory', 'TypeMismatchError')
      }
    }
    return new NodeDirectoryHandle(childPath, this.faults) as unknown as FileSystemDirectoryHandle
  }

  async getFileHandle(name: string, options?: FileSystemGetFileOptions) {
    const filePath = join(this.path, name)
    if (options?.create) {
      await mkdir(this.path, { recursive: true })
      try {
        await stat(filePath)
      } catch {
        await writeFile(filePath, '')
      }
    } else {
      let metadata
      try {
        metadata = await stat(filePath)
      } catch {
        throw new DOMException('File not found', 'NotFoundError')
      }
      if (!metadata.isFile()) {
        throw new DOMException('Not a file', 'TypeMismatchError')
      }
    }
    return new NodeFileHandle(filePath, name, this.faults) as unknown as FileSystemFileHandle
  }

  async *entries(): AsyncIterableIterator<[string, FileSystemHandle]> {
    const entries = await readdir(this.path, { withFileTypes: true })
    for (const entry of entries) {
      const entryPath = join(this.path, entry.name)
      if (entry.isDirectory()) {
        yield [entry.name, new NodeDirectoryHandle(entryPath, this.faults) as unknown as FileSystemDirectoryHandle]
      } else if (entry.isFile()) {
        yield [entry.name, new NodeFileHandle(entryPath, entry.name, this.faults) as unknown as FileSystemFileHandle]
      }
    }
  }

  async removeEntry(name: string, options?: FileSystemRemoveOptions) {
    const targetPath = join(this.path, name)
    await rm(targetPath, { recursive: options?.recursive ?? false, force: true })
    this.faults.onRemove?.(targetPath)
  }
}

export async function createRealE2eDirectory(options?: { faults?: NodeFileSystemFaults }) {
  const configuredRoot = process.env.WHITEBOARD_E2E_ROOT
  const parentRoot = configuredRoot || join(tmpdir(), 'flow-whiteboard-e2e-projects')
  await mkdir(parentRoot, { recursive: true })
  const runRoot = await mkdtemp(join(parentRoot, '测试 项目-'))
  const handle = new NodeDirectoryHandle(runRoot, options?.faults)

  return {
    path: runRoot,
    handle: handle as unknown as FileSystemDirectoryHandle,
    cleanup: async () => {
      if (process.env.KEEP_E2E_PROJECTS === '1') {
        return
      }
      await rm(runRoot, { recursive: true, force: true })
    },
  }
}
