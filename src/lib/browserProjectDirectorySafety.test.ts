import { describe, expect, it, vi } from 'vitest'
import type { StoredFlowDocument } from './flowStorage'
import {
  FLOWBOARD_CREATING_FILENAME,
  createProjectInParentDirectory,
  openExistingProjectDirectory,
  validateProjectDirectoryName,
} from './browserProjectDirectorySafety'
import { joinRelativePath, writeBoardDocumentFile } from './boardFileStorage'
import {
  WHITEBOARD_ASSET_INDEX_FILENAME,
  WHITEBOARD_ASSETS_DIRECTORY,
  WHITEBOARD_BOARDS_DIRECTORY,
  WHITEBOARD_PROJECT_FORMAT,
  WHITEBOARD_PROJECT_MANIFEST_FILENAME,
  createEmptyProjectManifest,
  serializeProjectManifest,
} from './projectManifestStorage'

type MemoryEntry = MemoryDirectoryHandle | MemoryFileHandle

type MemoryFsContext = {
  failWriteNames: Set<string>
  failGetFileNames: Set<string>
}

const notFound = () => new DOMException('Entry not found', 'NotFoundError')
const typeMismatch = () => new DOMException('Entry type mismatch', 'TypeMismatchError')

class MemoryFileHandle {
  readonly kind = 'file' as const
  lastModified = Date.now()
  readonly name: string
  private context: MemoryFsContext
  private content: string

  constructor(
    name: string,
    context: MemoryFsContext,
    content = '',
  ) {
    this.name = name
    this.context = context
    this.content = content
  }

  async getFile() {
    if (this.context.failGetFileNames.has(this.name)) {
      throw new Error(`Read failed for ${this.name}`)
    }

    return new File([this.content], this.name, { lastModified: this.lastModified })
  }

  async createWritable() {
    let nextContent = this.content

    return {
      write: async (data: FileSystemWriteChunkType) => {
        if (this.context.failWriteNames.has(this.name)) {
          throw new Error(`Write failed for ${this.name}`)
        }

        nextContent = typeof data === 'string' ? data : JSON.stringify(data)
      },
      close: async () => {
        this.content = nextContent
        this.lastModified = Date.now()
      },
    } as FileSystemWritableFileStream
  }

  text() {
    return this.content
  }
}

class MemoryDirectoryHandle {
  readonly kind = 'directory' as const
  permission: PermissionState = 'granted'
  readonly entriesMap = new Map<string, MemoryEntry>()
  readonly removedEntries: string[] = []
  readonly name: string
  private context: MemoryFsContext

  constructor(
    name: string,
    context: MemoryFsContext = { failWriteNames: new Set(), failGetFileNames: new Set() },
  ) {
    this.name = name
    this.context = context
  }

  failWritesFor(name: string) {
    this.context.failWriteNames.add(name)
  }

  failReadsFor(name: string) {
    this.context.failGetFileNames.add(name)
  }

  async queryPermission() {
    return this.permission
  }

  async requestPermission() {
    return this.permission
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

    const directory = new MemoryDirectoryHandle(name, this.context)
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

    const file = new MemoryFileHandle(name, this.context)
    this.entriesMap.set(name, file)
    return file
  }

  async removeEntry(name: string) {
    if (!this.entriesMap.has(name)) {
      throw notFound()
    }

    this.entriesMap.delete(name)
    this.removedEntries.push(name)
  }

  async *entries(): AsyncIterableIterator<[string, FileSystemHandle]> {
    for (const [name, entry] of this.entriesMap) {
      yield [name, entry as unknown as FileSystemHandle]
    }
  }

  async putFile(relativePath: string, content = '') {
    const segments = relativePath.split('/').filter(Boolean)
    const fileName = segments.pop()

    if (!fileName) {
      throw new Error('Missing file name')
    }

    const directory = await this.ensureDirectoryPath(segments)

    const file = new MemoryFileHandle(fileName, this.context, content)
    directory.entriesMap.set(fileName, file)
    return file
  }

  async putDirectory(relativePath: string) {
    return this.ensureDirectoryPath(relativePath.split('/').filter(Boolean))
  }

  async has(relativePath: string) {
    return !!(await this.getEntry(relativePath))
  }

  async getEntry(relativePath: string): Promise<MemoryEntry | null> {
    return this.getEntryFromSegments(relativePath.split('/').filter(Boolean))
  }

  private async ensureDirectoryPath(segments: string[]): Promise<MemoryDirectoryHandle> {
    const [head, ...tail] = segments

    if (!head) {
      return this
    }

    const directory = await this.getDirectoryHandle(head, { create: true })
    return directory.ensureDirectoryPath(tail)
  }

  private async getEntryFromSegments(segments: string[]): Promise<MemoryEntry | null> {
    const [head, ...tail] = segments

    if (!head) {
      return this
    }

    const nextEntry = this.entriesMap.get(head)

    if (!nextEntry) {
      return null
    }

    if (tail.length === 0) {
      return nextEntry
    }

    return nextEntry.kind === 'directory' ? nextEntry.getEntryFromSegments(tail) : null
  }
}

const initialDocument = (id = 'flow-test'): StoredFlowDocument => ({
  id,
  title: 'Initial board',
  updatedAt: '2026-06-18T00:00:00.000Z',
  canvasColor: 'mist',
  nodes: [],
  edges: [],
  viewport: { x: 0, y: 0, zoom: 1 },
})

async function seedValidProject(
  root: MemoryDirectoryHandle,
  options?: {
    manifest?: Record<string, unknown>
    boardPath?: string
    assetIndex?: Record<string, unknown>
  },
) {
  const document = initialDocument()
  const boardPath = options?.boardPath ?? joinRelativePath(WHITEBOARD_BOARDS_DIRECTORY, `${document.id}.board.json`)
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
    JSON.stringify(options?.assetIndex ?? { format: 'whiteboard-assets-v1', images: [], videos: [] }),
  )
  await root.putFile(
    WHITEBOARD_PROJECT_MANIFEST_FILENAME,
    options?.manifest
      ? JSON.stringify(options.manifest)
      : serializeProjectManifest(manifest),
  )
}

async function updateManifest(
  root: MemoryDirectoryHandle,
  update: (manifest: Record<string, unknown>) => void,
) {
  const manifestEntry = await root.getEntry(WHITEBOARD_PROJECT_MANIFEST_FILENAME)
  if (!manifestEntry || manifestEntry.kind !== 'file') {
    throw new Error('Expected project manifest file')
  }
  const manifest = JSON.parse(manifestEntry.text()) as Record<string, unknown>
  update(manifest)
  await root.putFile(WHITEBOARD_PROJECT_MANIFEST_FILENAME, JSON.stringify(manifest))
}

function expectSentinels(parent: MemoryDirectoryHandle) {
  return Promise.all([
    expect(parent.has('DO_NOT_DELETE.txt')).resolves.toBe(true),
    expect(parent.has('photos')).resolves.toBe(true),
    expect(parent.has('other-project')).resolves.toBe(true),
  ])
}

describe('validateProjectDirectoryName', () => {
  it.each([
    ['', 'empty'],
    ['   ', 'blank'],
    ['has/slash', 'path-separator'],
    ['has\\slash', 'path-separator'],
    ['.', 'dot-name'],
    ['..', 'dot-name'],
    ['CON', 'windows-reserved-name'],
    ['name.', 'trailing-dot-or-space'],
    ['name ', 'trailing-dot-or-space'],
    ['a'.repeat(121), 'too-long'],
  ])('rejects invalid project name %j', (name, code) => {
    const result = validateProjectDirectoryName(name)
    expect(result.ok).toBe(false)
    expect(result.ok ? [] : result.errors.map((error) => error.code)).toContain(code)
  })

  it.each(['中文项目', 'Project 🚀', 'Project With Spaces'])('accepts project name %j', (name) => {
    expect(validateProjectDirectoryName(name).ok).toBe(true)
  })
})

describe('createProjectInParentDirectory', () => {
  it('creates a new child project and removes the creating marker without touching sibling content', async () => {
    const parent = new MemoryDirectoryHandle('parent')
    await parent.putFile('DO_NOT_DELETE.txt', 'safe')
    await parent.putDirectory('photos')
    await parent.putDirectory('other-project')

    const result = await createProjectInParentDirectory({
      parentDirectoryHandle: parent as unknown as FileSystemDirectoryHandle,
      projectName: '新项目 🚀',
      projectId: 'project-new',
      initialDocument: initialDocument('flow-new'),
    })

    expect(result.status).toBe('success')
    await expectSentinels(parent)
    await expect(parent.has(`新项目 🚀/${WHITEBOARD_PROJECT_MANIFEST_FILENAME}`)).resolves.toBe(true)
    await expect(parent.has(`新项目 🚀/${FLOWBOARD_CREATING_FILENAME}`)).resolves.toBe(false)
  })

  it('does not reopen the created project through the read layer', async () => {
    const parent = new MemoryDirectoryHandle('parent')
    parent.failReadsFor(WHITEBOARD_PROJECT_MANIFEST_FILENAME)

    const result = await createProjectInParentDirectory({
      parentDirectoryHandle: parent as unknown as FileSystemDirectoryHandle,
      projectName: 'Init Only Project',
      projectId: 'project-init-only',
      initialDocument: initialDocument('flow-init-only'),
    })

    expect(result.status).toBe('success')
    expect(result.status === 'success' ? result.project.snapshot.id : '').toBe('project-init-only')
    await expect(parent.has(`Init Only Project/${WHITEBOARD_PROJECT_MANIFEST_FILENAME}`)).resolves.toBe(true)
  })

  it('requires confirmation for a same-name empty directory', async () => {
    const parent = new MemoryDirectoryHandle('parent')
    await parent.putDirectory('Empty Project')

    const conflict = await createProjectInParentDirectory({
      parentDirectoryHandle: parent as unknown as FileSystemDirectoryHandle,
      projectName: 'Empty Project',
      initialDocument: initialDocument(),
    })

    expect(conflict.status).toBe('conflict')
    expect(conflict.status === 'conflict' ? conflict.conflicts.map((item) => item.kind) : []).toContain('empty-directory')

    const success = await createProjectInParentDirectory({
      parentDirectoryHandle: parent as unknown as FileSystemDirectoryHandle,
      projectName: 'Empty Project',
      initialDocument: initialDocument(),
      allowExistingEmptyDirectory: true,
    })

    expect(success.status).toBe('success')
  })

  it('rejects same-name non-empty directories and reports managed path conflicts', async () => {
    const parent = new MemoryDirectoryHandle('parent')
    await parent.putFile('DO_NOT_DELETE.txt', 'safe')
    await parent.putDirectory('photos')
    await parent.putDirectory('other-project')
    const target = await parent.putDirectory('Existing Project')
    await target.putFile('notes.txt', 'user content')
    await target.putFile(WHITEBOARD_PROJECT_MANIFEST_FILENAME, '{}')
    await target.putDirectory(WHITEBOARD_BOARDS_DIRECTORY)
    await target.putDirectory(WHITEBOARD_ASSETS_DIRECTORY)

    const result = await createProjectInParentDirectory({
      parentDirectoryHandle: parent as unknown as FileSystemDirectoryHandle,
      projectName: 'Existing Project',
      initialDocument: initialDocument(),
    })

    expect(result.status).toBe('conflict')
    expect(result.status === 'conflict' ? result.conflicts.map((item) => item.kind) : []).toEqual(
      expect.arrayContaining(['non-empty-directory', 'manifest', 'boards', 'assets']),
    )
    await expect(parent.has('Existing Project/notes.txt')).resolves.toBe(true)
    await expectSentinels(parent)
  })

  it('keeps the creating marker when a mid-initialization write fails', async () => {
    const parent = new MemoryDirectoryHandle('parent')
    await parent.putFile('DO_NOT_DELETE.txt', 'safe')
    await parent.putDirectory('photos')
    await parent.putDirectory('other-project')
    parent.failWritesFor(WHITEBOARD_ASSET_INDEX_FILENAME)

    const result = await createProjectInParentDirectory({
      parentDirectoryHandle: parent as unknown as FileSystemDirectoryHandle,
      projectName: 'Broken Project',
      initialDocument: initialDocument(),
    })

    expect(result.status).toBe('failed')
    await expect(parent.has(`Broken Project/${FLOWBOARD_CREATING_FILENAME}`)).resolves.toBe(true)
    await expectSentinels(parent)
  })

  it('returns failed and leaves the incomplete marker when readback fails', async () => {
    const parent = new MemoryDirectoryHandle('parent')
    parent.failReadsFor('flow-readback.board.json')

    const result = await createProjectInParentDirectory({
      parentDirectoryHandle: parent as unknown as FileSystemDirectoryHandle,
      projectName: 'Readback Project',
      initialDocument: initialDocument('flow-readback'),
    })

    expect(result.status).toBe('failed')
    await expect(parent.has(`Readback Project/${FLOWBOARD_CREATING_FILENAME}`)).resolves.toBe(true)
  })

  it('returns permission-denied without creating a child directory', async () => {
    const parent = new MemoryDirectoryHandle('parent')
    parent.permission = 'denied'

    const result = await createProjectInParentDirectory({
      parentDirectoryHandle: parent as unknown as FileSystemDirectoryHandle,
      projectName: 'Denied Project',
      initialDocument: initialDocument(),
    })

    expect(result.status).toBe('permission-denied')
    await expect(parent.has('Denied Project')).resolves.toBe(false)
  })
})

describe('openExistingProjectDirectory', () => {
  it('opens a valid project', async () => {
    const root = new MemoryDirectoryHandle('project')
    await seedValidProject(root)

    const result = await openExistingProjectDirectory(root as unknown as FileSystemDirectoryHandle)

    expect(result.status).toBe('success')
    expect(result.status === 'success' ? result.project.snapshot.id : '').toBe('project-test')
  })

  it('can validate a pre-authorized directory without querying or requesting permission', async () => {
    const root = new MemoryDirectoryHandle('project')
    await seedValidProject(root)
    root.permission = 'prompt'
    const queryPermission = vi.spyOn(root, 'queryPermission')
    const requestPermission = vi.spyOn(root, 'requestPermission')

    const result = await openExistingProjectDirectory(
      root as unknown as FileSystemDirectoryHandle,
      { skipPermissionCheck: true },
    )

    expect(result.status).toBe('success')
    expect(queryPermission).not.toHaveBeenCalled()
    expect(requestPermission).not.toHaveBeenCalled()
  })

  it('rejects a mismatched project id from the manifest before reading project boards', async () => {
    const root = new MemoryDirectoryHandle('project')
    await seedValidProject(root)
    root.failReadsFor('flow-test.board.json')

    const result = await openExistingProjectDirectory(
      root as unknown as FileSystemDirectoryHandle,
      {
        skipPermissionCheck: true,
        expectedProjectId: 'another-project',
        expectedFlowId: 'flow-test',
      },
    )

    expect(result).toEqual({
      status: 'project-id-mismatch',
      expectedProjectId: 'another-project',
      actualProjectId: 'project-test',
    })
  })

  it('rejects a missing requested flow from the manifest before loading the directory', async () => {
    const root = new MemoryDirectoryHandle('project')
    await seedValidProject(root)
    root.failReadsFor('flow-test.board.json')

    const result = await openExistingProjectDirectory(
      root as unknown as FileSystemDirectoryHandle,
      {
        skipPermissionCheck: true,
        expectedProjectId: 'project-test',
        expectedFlowId: 'missing-flow',
      },
    )

    expect(result).toEqual({
      status: 'board-id-mismatch',
      expectedFlowId: 'missing-flow',
      actualProjectId: 'project-test',
    })
  })

  it.each([
    ['schemaVersion', 0, 'manifest-schema-version-unsupported'],
    ['schemaVersion', 2, 'manifest-schema-version-unsupported'],
    ['revision', -1, 'manifest-revision'],
    ['revision', Number.MAX_SAFE_INTEGER + 1, 'manifest-revision'],
  ] as const)('rejects invalid manifest %s=%s', async (field, value, expectedCode) => {
    const root = new MemoryDirectoryHandle('project')
    await seedValidProject(root)
    await updateManifest(root, (manifest) => {
      manifest[field] = value
    })

    const result = await openExistingProjectDirectory(root as unknown as FileSystemDirectoryHandle)

    expect(result.status).toBe('invalid')
    if (result.status === 'invalid') {
      expect(result.errors.map((error) => error.code)).toContain(expectedCode)
    }
  })

  it('rejects a manifest board id that differs from the referenced board document', async () => {
    const root = new MemoryDirectoryHandle('project')
    await seedValidProject(root)
    await updateManifest(root, (manifest) => {
      const boards = manifest.boards as Array<Record<string, unknown>>
      boards[0].id = 'another-board'
    })

    const result = await openExistingProjectDirectory(root as unknown as FileSystemDirectoryHandle)

    expect(result.status).toBe('invalid')
    if (result.status === 'invalid') {
      expect(result.errors.map((error) => error.code)).toContain('board-id-mismatch')
    }
  })

  it('opens a named project entry when the fixed entry is empty', async () => {
    const root = new MemoryDirectoryHandle('project')
    await seedValidProject(root)
    const fixedEntry = await root.getEntry(WHITEBOARD_PROJECT_MANIFEST_FILENAME)

    if (!fixedEntry || fixedEntry.kind !== 'file') {
      throw new Error('Expected fixed manifest file')
    }

    await root.putFile('CG预告.flowboard-project', fixedEntry.text())
    await root.putFile(WHITEBOARD_PROJECT_MANIFEST_FILENAME, '')

    const result = await openExistingProjectDirectory(root as unknown as FileSystemDirectoryHandle)

    expect(result.status).toBe('success')
    expect(result.status === 'success' ? result.project.snapshot.title : '').toBe('Project Test')
  })

  it('loads the exact manifest entry that passed strict validation', async () => {
    const root = new MemoryDirectoryHandle('project')
    await seedValidProject(root)
    const fixedEntry = await root.getEntry(WHITEBOARD_PROJECT_MANIFEST_FILENAME)

    if (!fixedEntry || fixedEntry.kind !== 'file') {
      throw new Error('Expected fixed manifest file')
    }

    const competingManifest = JSON.parse(fixedEntry.text()) as Record<string, unknown>
    competingManifest.id = 'competing-project'
    competingManifest.projectId = 'competing-project'
    await root.putFile('000-competing.flowboard-project', JSON.stringify(competingManifest))

    const result = await openExistingProjectDirectory(root as unknown as FileSystemDirectoryHandle)

    expect(result.status).toBe('success')
    expect(result.status === 'success' ? result.project.snapshot.id : '').toBe('project-test')
    expect(result.status === 'success' ? result.project.manifestHandle.name : '').toBe(
      WHITEBOARD_PROJECT_MANIFEST_FILENAME,
    )
  })

  it('returns not-a-project for ordinary folders and folders without a manifest', async () => {
    const root = new MemoryDirectoryHandle('ordinary')
    await root.putFile('notes.txt', 'hello')

    await expect(openExistingProjectDirectory(root as unknown as FileSystemDirectoryHandle))
      .resolves.toMatchObject({ status: 'not-a-project' })
  })

  it('returns not-a-project for legacy-only project directories without migrating them', async () => {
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
          document: initialDocument('flow-test'),
        }],
      },
      assets: [],
      videoAssets: [],
    }))

    await expect(openExistingProjectDirectory(root as unknown as FileSystemDirectoryHandle))
      .resolves.toMatchObject({ status: 'not-a-project' })
    await expect(root.has(WHITEBOARD_BOARDS_DIRECTORY)).resolves.toBe(false)
    await expect(root.has(WHITEBOARD_ASSETS_DIRECTORY)).resolves.toBe(false)
  })

  it('rejects damaged manifests, wrong formats, old versions, and newer versions', async () => {
    const damaged = new MemoryDirectoryHandle('damaged')
    await damaged.putFile(WHITEBOARD_PROJECT_MANIFEST_FILENAME, '{')
    await expect(openExistingProjectDirectory(damaged as unknown as FileSystemDirectoryHandle))
      .resolves.toMatchObject({ status: 'invalid' })

    const wrongFormat = new MemoryDirectoryHandle('wrong')
    await seedValidProject(wrongFormat, { manifest: { format: 'other', version: 1 } })
    await expect(openExistingProjectDirectory(wrongFormat as unknown as FileSystemDirectoryHandle))
      .resolves.toMatchObject({ status: 'invalid' })

    const oldVersion = new MemoryDirectoryHandle('old')
    await seedValidProject(oldVersion, { manifest: { format: WHITEBOARD_PROJECT_FORMAT, version: 0, projectId: 'project-test', boards: [] } })
    await expect(openExistingProjectDirectory(oldVersion as unknown as FileSystemDirectoryHandle))
      .resolves.toMatchObject({ status: 'migration-required', version: '0' })

    const newVersion = new MemoryDirectoryHandle('new')
    await seedValidProject(newVersion, { manifest: { format: WHITEBOARD_PROJECT_FORMAT, version: 99, projectId: 'project-test', boards: [] } })
    await expect(openExistingProjectDirectory(newVersion as unknown as FileSystemDirectoryHandle))
      .resolves.toMatchObject({ status: 'newer-version', version: '99' })
  })

  it('rejects unsafe board and asset paths', async () => {
    const traversal = new MemoryDirectoryHandle('traversal')
    await seedValidProject(traversal, { boardPath: '../outside.board.json' })
    await expect(openExistingProjectDirectory(traversal as unknown as FileSystemDirectoryHandle))
      .resolves.toMatchObject({ status: 'invalid' })

    const encodedTraversal = new MemoryDirectoryHandle('encoded-traversal')
    await seedValidProject(encodedTraversal, { boardPath: '%2e%2e/outside.board.json' })
    await expect(openExistingProjectDirectory(encodedTraversal as unknown as FileSystemDirectoryHandle))
      .resolves.toMatchObject({ status: 'invalid' })

    const absolute = new MemoryDirectoryHandle('absolute')
    await seedValidProject(absolute, { boardPath: 'C:\\Users\\me\\board.board.json' })
    await expect(openExistingProjectDirectory(absolute as unknown as FileSystemDirectoryHandle))
      .resolves.toMatchObject({ status: 'invalid' })

    const assetTraversal = new MemoryDirectoryHandle('asset')
    await seedValidProject(assetTraversal, {
      assetIndex: {
        format: 'whiteboard-assets-v1',
        images: [{ variants: { original: '../outside.png' } }],
        videos: [],
      },
    })
    await expect(openExistingProjectDirectory(assetTraversal as unknown as FileSystemDirectoryHandle))
      .resolves.toMatchObject({ status: 'invalid' })

    const binaryAssetTraversal = new MemoryDirectoryHandle('binary-asset')
    await seedValidProject(binaryAssetTraversal, {
      assetIndex: {
        format: 'whiteboard-assets-v1',
        images: [],
        videos: [],
        files: [{ relativePath: '/tmp/outside.mp3' }],
      },
    })
    await expect(openExistingProjectDirectory(binaryAssetTraversal as unknown as FileSystemDirectoryHandle))
      .resolves.toMatchObject({ status: 'invalid' })
  })

  it('rejects a manifest path that is a directory', async () => {
    const root = new MemoryDirectoryHandle('project')
    await root.putDirectory(WHITEBOARD_PROJECT_MANIFEST_FILENAME)

    await expect(openExistingProjectDirectory(root as unknown as FileSystemDirectoryHandle))
      .resolves.toMatchObject({ status: 'invalid' })
  })

  it('returns incomplete-creation when a creating marker is present', async () => {
    const root = new MemoryDirectoryHandle('project')
    await seedValidProject(root)
    await root.putFile(FLOWBOARD_CREATING_FILENAME, '{}')

    await expect(openExistingProjectDirectory(root as unknown as FileSystemDirectoryHandle))
      .resolves.toMatchObject({ status: 'incomplete-creation' })
  })

  it('returns permission-denied without reading project files', async () => {
    const root = new MemoryDirectoryHandle('project')
    root.permission = 'denied'

    await expect(openExistingProjectDirectory(root as unknown as FileSystemDirectoryHandle))
      .resolves.toMatchObject({ status: 'permission-denied' })
  })
})
