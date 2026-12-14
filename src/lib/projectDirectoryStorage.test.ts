import { afterEach, describe, expect, it, vi } from 'vitest'
import type { StoredFlowDocument } from './flowStorage'
import { joinRelativePath, writeBoardDocumentFile } from './boardFileStorage'
import {
  WHITEBOARD_ASSET_INDEX_FILENAME,
  WHITEBOARD_ASSETS_DIRECTORY,
  WHITEBOARD_BOARDS_DIRECTORY,
  WHITEBOARD_IMAGE_ASSETS_DIRECTORY,
  WHITEBOARD_PROJECT_MANIFEST_FILENAME,
  createEmptyProjectManifest,
  serializeProjectManifest,
} from './projectManifestStorage'
import {
  initializeProjectDirectory,
  loadProjectFromDirectory,
  migrateLegacyProjectToDirectory,
} from './projectDirectoryStorage'

type MemoryEntry = MemoryDirectoryHandle | MemoryFileHandle

const notFound = () => new DOMException('Entry not found', 'NotFoundError')
const typeMismatch = () => new DOMException('Entry type mismatch', 'TypeMismatchError')
let writesBlocked = false
let writeAttempts = 0

class MemoryFileHandle {
  readonly kind = 'file' as const
  readonly name: string
  private content: BlobPart

  constructor(name: string, content: BlobPart = '') {
    this.name = name
    this.content = content
  }

  async getFile() {
    return new File([this.content], this.name)
  }

  async createWritable() {
    writeAttempts += 1

    if (writesBlocked) {
      throw new Error('Unexpected write')
    }

    let nextContent = this.content

    return {
      write: async (data: FileSystemWriteChunkType) => {
        nextContent = typeof data === 'string' || data instanceof Blob ? data : JSON.stringify(data)
      },
      close: async () => {
        this.content = nextContent
      },
    } as FileSystemWritableFileStream
  }
}

class MemoryDirectoryHandle {
  readonly kind = 'directory' as const
  readonly entriesMap = new Map<string, MemoryEntry>()
  readonly name: string

  constructor(name: string) {
    this.name = name
  }

  async getDirectoryHandle(name: string, options?: { create?: boolean }) {
    const existing = this.entriesMap.get(name)

    if (existing?.kind === 'directory') {
      return existing
    }

    if (existing?.kind === 'file') {
      throw typeMismatch()
    }

    if (!options?.create) {
      throw notFound()
    }

    const directory = new MemoryDirectoryHandle(name)
    this.entriesMap.set(name, directory)
    return directory
  }

  async getFileHandle(name: string, options?: { create?: boolean }) {
    const existing = this.entriesMap.get(name)

    if (existing?.kind === 'file') {
      return existing
    }

    if (existing?.kind === 'directory') {
      throw typeMismatch()
    }

    if (!options?.create) {
      throw notFound()
    }

    const file = new MemoryFileHandle(name)
    this.entriesMap.set(name, file)
    return file
  }

  async *entries(): AsyncIterableIterator<[string, FileSystemHandle]> {
    for (const [name, entry] of this.entriesMap) {
      yield [name, entry as unknown as FileSystemHandle]
    }
  }

  async putFile(relativePath: string, content: BlobPart = '') {
    const segments = relativePath.split('/').filter(Boolean)
    const fileName = segments.pop()

    if (!fileName) {
      throw new Error('Missing file name')
    }

    const directory = await this.ensureDirectoryPath(segments)
    const file = new MemoryFileHandle(fileName, content)
    directory.entriesMap.set(fileName, file)
    return file
  }

  async putDirectory(relativePath: string) {
    return this.ensureDirectoryPath(relativePath.split('/').filter(Boolean))
  }

  private async ensureDirectoryPath(segments: string[]): Promise<MemoryDirectoryHandle> {
    const [head, ...tail] = segments

    if (!head) {
      return this
    }

    const directory = await this.getDirectoryHandle(head, { create: true })
    return directory.ensureDirectoryPath(tail)
  }
}

const initialDocument = (): StoredFlowDocument => ({
  id: 'flow-test',
  title: 'Initial board',
  updatedAt: '2026-06-18T00:00:00.000Z',
  canvasColor: 'mist',
  nodes: [],
  edges: [],
  viewport: { x: 0, y: 0, zoom: 1 },
})

async function seedProject(root: MemoryDirectoryHandle) {
  const document = initialDocument()
  const boardPath = joinRelativePath(WHITEBOARD_BOARDS_DIRECTORY, `${document.id}.board.json`)
  const manifest = createEmptyProjectManifest({
    id: 'project-test',
    title: 'Project Test',
    createdAt: '2026-06-18T00:00:00.000Z',
    updatedAt: '2026-06-18T00:00:00.000Z',
  })

  manifest.lastBoardId = document.id
  manifest.lastBoardPath = boardPath
  manifest.boards = [{
    id: document.id,
    title: document.title,
    updatedAt: document.updatedAt,
    pinned: false,
    order: 0,
    path: boardPath,
    canvasColor: document.canvasColor,
  }]

  await root.putDirectory(WHITEBOARD_BOARDS_DIRECTORY)
  await root.putDirectory(WHITEBOARD_ASSETS_DIRECTORY)
  await writeBoardDocumentFile(root as unknown as FileSystemDirectoryHandle, boardPath, document)
  await root.putFile(
    joinRelativePath(WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_ASSET_INDEX_FILENAME),
    JSON.stringify({ format: 'whiteboard-assets-v1', images: [], videos: [] }),
  )
  await root.putFile(WHITEBOARD_PROJECT_MANIFEST_FILENAME, serializeProjectManifest(manifest))
}

describe('loadProjectFromDirectory', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    writesBlocked = false
    writeAttempts = 0
  })

  it('reads projects without writing files', async () => {
    const root = new MemoryDirectoryHandle('project')
    await seedProject(root)
    writeAttempts = 0
    writesBlocked = true

    const loaded = await loadProjectFromDirectory(root as unknown as FileSystemDirectoryHandle)

    expect(loaded.snapshot.id).toBe('project-test')
    expect(writeAttempts).toBe(0)
  })

  it('uses the manifest as the complete board list and ignores unreferenced board files', async () => {
    const root = new MemoryDirectoryHandle('project')
    await seedProject(root)
    const orphanBoard: StoredFlowDocument = {
      ...initialDocument(),
      id: 'character-design-map',
      title: '角色流程板',
    }
    const orphanPath = joinRelativePath(WHITEBOARD_BOARDS_DIRECTORY, 'character-design-map.board.json')
    await writeBoardDocumentFile(root as unknown as FileSystemDirectoryHandle, orphanPath, orphanBoard)

    const loaded = await loadProjectFromDirectory(root as unknown as FileSystemDirectoryHandle)

    expect(loaded.snapshot.boards.map((board) => board.document.id)).toEqual(['flow-test'])
    expect(loaded.boardPathMap).not.toHaveProperty('character-design-map')
  })

  it('ignores a legacy demo board even when an older manifest still references it', async () => {
    const root = new MemoryDirectoryHandle('project')
    await seedProject(root)
    const demoBoard: StoredFlowDocument = {
      ...initialDocument(),
      id: 'character-design-map',
      title: '角色流程板',
    }
    const demoPath = joinRelativePath(WHITEBOARD_BOARDS_DIRECTORY, 'character-design-map.board.json')
    await writeBoardDocumentFile(root as unknown as FileSystemDirectoryHandle, demoPath, demoBoard)
    const manifestHandle = await root.getFileHandle(WHITEBOARD_PROJECT_MANIFEST_FILENAME)
    const manifestFile = await manifestHandle.getFile()
    const manifest = JSON.parse(await manifestFile.text())
    manifest.boards.push({
      id: demoBoard.id,
      title: demoBoard.title,
      updatedAt: demoBoard.updatedAt,
      pinned: false,
      order: 1,
      path: demoPath,
      canvasColor: demoBoard.canvasColor,
    })
    manifest.lastBoardId = demoBoard.id
    const writable = await manifestHandle.createWritable()
    await writable.write(serializeProjectManifest(manifest))
    await writable.close()

    const loaded = await loadProjectFromDirectory(root as unknown as FileSystemDirectoryHandle)

    expect(loaded.snapshot.boards.map((board) => board.document.id)).toEqual(['flow-test'])
    expect(loaded.snapshot.lastFlowId).toBe('flow-test')
  })

  it('recovers image assets that exist on disk but are missing from the asset index', async () => {
    vi.stubGlobal('Image', class {
      naturalWidth = 640
      naturalHeight = 480
      onload: (() => void) | null = null

      set src(_value: string) {
        this.onload?.()
      }
    })

    const root = new MemoryDirectoryHandle('project')
    const assetId = 'asset-orphan-image'
    await seedProject(root)
    await root.putFile(
      joinRelativePath(
        WHITEBOARD_ASSETS_DIRECTORY,
        WHITEBOARD_IMAGE_ASSETS_DIRECTORY,
        assetId,
        'full.png',
      ),
      new Blob(['image-bytes'], { type: 'image/png' }),
    )

    const loaded = await loadProjectFromDirectory(root as unknown as FileSystemDirectoryHandle)

    expect(loaded.imageAssets).toHaveLength(1)
    expect(loaded.imageAssets[0]).toMatchObject({
      id: assetId,
      mimeType: 'image/png',
      naturalWidth: 640,
      naturalHeight: 480,
    })
    expect(loaded.imageAssets[0]?.variants.full).toMatch(/^data:image\/png;base64,/)
  })

  it('fails closed instead of migrating a legacy project file', async () => {
    const root = new MemoryDirectoryHandle('legacy')
    await root.putFile('legacy.roleflow-project.json', JSON.stringify({
      format: 'role-flow-project-v1',
      project: {
        id: 'legacy-project',
        title: 'Legacy Project',
        updatedAt: '2026-06-18T00:00:00.000Z',
        lastFlowId: 'flow-test',
        folders: [],
        boards: [{
          summary: {
            id: 'flow-test',
            title: 'Legacy board',
            updatedAt: '2026-06-18T00:00:00.000Z',
            pinned: false,
            order: 0,
            canvasColor: 'mist',
            nodeCount: 0,
            edgeCount: 0,
            previewNodes: [],
          },
          document: initialDocument(),
        }],
      },
      assets: [],
      videoAssets: [],
    }))

    await expect(loadProjectFromDirectory(root as unknown as FileSystemDirectoryHandle))
      .rejects.toThrow()
    expect(root.entriesMap.has(WHITEBOARD_BOARDS_DIRECTORY)).toBe(false)
    expect(root.entriesMap.has(WHITEBOARD_ASSETS_DIRECTORY)).toBe(false)
    expect(root.entriesMap.has('legacy.roleflow-project.json')).toBe(true)
  })

  it('fails closed on a broken manifest even when a legacy file is present', async () => {
    const root = new MemoryDirectoryHandle('broken')
    await root.putFile(WHITEBOARD_PROJECT_MANIFEST_FILENAME, '{')
    await root.putFile('legacy.roleflow-project.json', JSON.stringify({
      format: 'role-flow-project-v1',
      project: {
        id: 'legacy-project',
        title: 'Legacy Project',
        updatedAt: '2026-06-18T00:00:00.000Z',
        lastFlowId: 'flow-test',
        folders: [],
        boards: [{
          summary: {
            id: 'flow-test',
            title: 'Legacy board',
            updatedAt: '2026-06-18T00:00:00.000Z',
            pinned: false,
            order: 0,
            canvasColor: 'mist',
            nodeCount: 0,
            edgeCount: 0,
            previewNodes: [],
          },
          document: initialDocument(),
        }],
      },
      assets: [],
      videoAssets: [],
    }))

    await expect(loadProjectFromDirectory(root as unknown as FileSystemDirectoryHandle))
      .rejects.toThrow()
    expect(root.entriesMap.has(WHITEBOARD_BOARDS_DIRECTORY)).toBe(false)
    expect(root.entriesMap.has(WHITEBOARD_ASSETS_DIRECTORY)).toBe(false)
  })

  it('blocks legacy destructive initialization in web mode', async () => {
    const root = new MemoryDirectoryHandle('project')

    await expect(initializeProjectDirectory({
      directoryHandle: root as unknown as FileSystemDirectoryHandle,
      projectId: 'project-new',
      projectTitle: 'Project New',
      initialDocument: initialDocument(),
    })).rejects.toThrow('LEGACY_MIGRATION_DISABLED_IN_WEB_MODE')
    expect(root.entriesMap.size).toBe(0)
  })

  it('blocks explicit legacy migration in web mode', async () => {
    const root = new MemoryDirectoryHandle('legacy')
    const document = initialDocument()

    await expect(migrateLegacyProjectToDirectory({
      directoryHandle: root as unknown as FileSystemDirectoryHandle,
      legacyProject: {
        snapshot: {
          id: 'legacy-project',
          title: 'Legacy Project',
          updatedAt: '2026-06-18T00:00:00.000Z',
          lastFlowId: document.id,
          folders: [],
          boards: [{
            summary: {
              id: document.id,
              title: document.title,
              updatedAt: document.updatedAt,
              pinned: false,
              order: 0,
              canvasColor: document.canvasColor,
              nodeCount: 0,
              edgeCount: 0,
              previewNodes: [],
            },
            document,
          }],
        },
        imageAssets: [],
        videoAssets: [],
      },
      legacyFileName: 'legacy.roleflow-project.json',
    })).rejects.toThrow('LEGACY_MIGRATION_DISABLED_IN_WEB_MODE')
    expect(root.entriesMap.size).toBe(0)
  })
})
