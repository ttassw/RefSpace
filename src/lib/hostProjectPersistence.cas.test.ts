import { describe, expect, it } from 'vitest'
import type { Node } from 'reactflow'
import type { AtomicTextWrite, DesktopHost, HostResult, ProjectRootToken, WriteResult } from '../platform'
import { serializeBoardDocumentFile } from './boardFileStorage'
import type { StoredFlowDocument, StoredFlowSummary, StoredNodeData } from './flowStorage'
import { createEmptyProjectManifest, serializeProjectManifest, WHITEBOARD_PROJECT_MANIFEST_FILENAME } from './projectManifestStorage'
import { saveCurrentProjectToHost } from './projectPersistenceService'

const PROJECT_ROOT = 'test-root'
const BOARD_PATH = 'boards/board-a.board.json'

function node(title: string): Node<StoredNodeData> {
  return {
    id: 'node-a',
    type: 'editableText',
    position: { x: 12, y: 34 },
    selected: true,
    data: { title, contentHtml: `<div>${title}</div>`, promptBlocks: [], tone: 'mist' },
  }
}

function document(title: string): StoredFlowDocument {
  return {
    schemaVersion: 1,
    revision: 0,
    id: 'board-a',
    title: 'Board A',
    updatedAt: '2026-07-10T00:00:00.000Z',
    canvasColor: 'mist',
    nodes: [node(title)],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 },
  }
}

function summary(item: StoredFlowDocument): StoredFlowSummary {
  return {
    id: item.id,
    title: item.title,
    updatedAt: item.updatedAt,
    pinned: false,
    order: 0,
    canvasColor: item.canvasColor,
    nodeCount: item.nodes.length,
    edgeCount: item.edges.length,
    previewNodes: [],
  }
}

class CasMemoryHost implements DesktopHost {
  readonly runtime = 'tauri' as const
  readonly files = new Map<string, string>()
  readonly batches: AtomicTextWrite[][] = []
  beforeNextCas: (() => void) | null = null
  private casTail = Promise.resolve()

  async selectProjectDirectory() {
    return { status: 'success' as const, projectRoot: PROJECT_ROOT, name: 'Test' }
  }

  async readTextFile(_projectRoot: ProjectRootToken, relativePath: string) {
    const contents = this.files.get(relativePath)
    return contents === undefined
      ? { status: 'failed' as const, error: { code: 'not-found', message: 'Not found', path: relativePath } }
      : { status: 'success' as const, contents }
  }

  async readBinaryFile() {
    return { status: 'failed' as const, error: { code: 'not-found', message: 'Not found' } }
  }

  async writeTextFileAtomic(_projectRoot: ProjectRootToken, relativePath: string, contents: string) {
    this.files.set(relativePath, contents)
    return { status: 'success' as const, bytesWritten: contents.length }
  }

  async writeTextFilesAtomicCas(
    _projectRoot: ProjectRootToken,
    manifestRelativePath: string,
    expectedPreviousRevision: number,
    writes: AtomicTextWrite[],
  ): Promise<WriteResult> {
    let release: () => void = () => {}
    const previous = this.casTail
    this.casTail = new Promise<void>((resolve) => { release = resolve })
    await previous
    try {
      this.beforeNextCas?.()
      this.beforeNextCas = null
      const current = this.files.get(manifestRelativePath)
      const actualRevision = current ? Number((JSON.parse(current) as { revision?: number }).revision ?? 0) : 0
      if (actualRevision !== expectedPreviousRevision) {
        return {
          status: 'failed',
          error: {
            code: 'revision-conflict',
            message: `Project revision conflict: expected ${expectedPreviousRevision}, found ${actualRevision}`,
            path: manifestRelativePath,
          },
        }
      }
      this.batches.push(writes)
      for (const write of writes.filter((item) => item.relativePath !== manifestRelativePath)) {
        this.files.set(write.relativePath, write.contents)
      }
      const manifestWrite = writes.find((item) => item.relativePath === manifestRelativePath)
      if (!manifestWrite) {
        return { status: 'failed', error: { code: 'missing-manifest', message: 'Missing manifest' } }
      }
      this.files.set(manifestRelativePath, manifestWrite.contents)
      return { status: 'success', bytesWritten: writes.reduce((total, item) => total + item.contents.length, 0) }
    } finally {
      release()
    }
  }

  async writeBinaryFileAtomic(): Promise<WriteResult> {
    return { status: 'success' }
  }

  async createDirectory(): Promise<HostResult> {
    return { status: 'success' }
  }

  async pathExists(_projectRoot: ProjectRootToken, relativePath: string) {
    return this.files.has(relativePath)
  }

  async removePath(_projectRoot: ProjectRootToken, relativePath: string): Promise<HostResult> {
    this.files.delete(relativePath)
    return { status: 'success' }
  }

  async revealInFileManager(): Promise<HostResult> {
    return { status: 'success' }
  }
}

function seedHost(host: CasMemoryHost) {
  const initial = document('Initial')
  const manifest = createEmptyProjectManifest({
    id: 'project-host',
    title: 'Host Project',
    createdAt: '2026-07-10T00:00:00.000Z',
    updatedAt: '2026-07-10T00:00:00.000Z',
  })
  manifest.lastBoardId = initial.id
  manifest.lastBoardPath = BOARD_PATH
  manifest.boards = [{
    id: initial.id,
    title: initial.title,
    updatedAt: initial.updatedAt,
    pinned: false,
    order: 0,
    path: BOARD_PATH,
    canvasColor: initial.canvasColor,
  }]
  host.files.set(WHITEBOARD_PROJECT_MANIFEST_FILENAME, serializeProjectManifest(manifest))
  host.files.set(BOARD_PATH, serializeBoardDocumentFile(initial))
}

async function save(host: CasMemoryHost, nextDocument: StoredFlowDocument, revision: number, expectedPreviousRevision: number) {
  return saveCurrentProjectToHost({
    host,
    projectRoot: PROJECT_ROOT,
    manifestPath: WHITEBOARD_PROJECT_MANIFEST_FILENAME,
    projectId: 'project-host',
    projectTitle: 'Host Project',
    activeBoardId: nextDocument.id,
    activeDocument: nextDocument,
    allDocuments: [nextDocument],
    folders: [],
    boardSummaries: [summary(nextDocument)],
    dirtyBoardIds: [nextDocument.id],
    revision,
    expectedPreviousRevision,
  })
}

describe('host project CAS persistence', () => {
  it('commits board and manifest in one CAS batch and strips runtime fields', async () => {
    const host = new CasMemoryHost()
    seedHost(host)

    await expect(save(host, document('Saved'), 1, 0)).resolves.toMatchObject({ status: 'success' })
    expect(JSON.parse(host.files.get(WHITEBOARD_PROJECT_MANIFEST_FILENAME) ?? '{}')).toMatchObject({ revision: 1 })
    expect(JSON.parse(host.files.get(BOARD_PATH) ?? '{}')).toMatchObject({ revision: 1 })
    expect(host.files.get(BOARD_PATH)).not.toContain('"selected"')
    expect(host.batches).toHaveLength(1)
    expect(host.batches[0].at(-1)?.relativePath).toBe(WHITEBOARD_PROJECT_MANIFEST_FILENAME)
  })

  it('detects a revision change between preflight read and host commit without touching the board', async () => {
    const host = new CasMemoryHost()
    seedHost(host)
    const originalBoard = host.files.get(BOARD_PATH)
    host.beforeNextCas = () => {
      const manifest = JSON.parse(host.files.get(WHITEBOARD_PROJECT_MANIFEST_FILENAME) ?? '{}') as Record<string, unknown>
      host.files.set(WHITEBOARD_PROJECT_MANIFEST_FILENAME, JSON.stringify({ ...manifest, revision: 5 }))
    }

    await expect(save(host, document('Stale'), 1, 0)).resolves.toMatchObject({
      status: 'failed',
      stage: 'revision-conflict',
    })
    expect(host.files.get(BOARD_PATH)).toBe(originalBoard)
    expect(host.batches).toHaveLength(0)
  })

  it('allows only one of two same-revision host batches to commit', async () => {
    const host = new CasMemoryHost()
    seedHost(host)
    const manifest = JSON.parse(host.files.get(WHITEBOARD_PROJECT_MANIFEST_FILENAME) ?? '{}') as Record<string, unknown>
    const first = host.writeTextFilesAtomicCas(PROJECT_ROOT, WHITEBOARD_PROJECT_MANIFEST_FILENAME, 0, [{
      relativePath: WHITEBOARD_PROJECT_MANIFEST_FILENAME,
      contents: JSON.stringify({ ...manifest, revision: 1, marker: 'first' }),
    }])
    const second = host.writeTextFilesAtomicCas(PROJECT_ROOT, WHITEBOARD_PROJECT_MANIFEST_FILENAME, 0, [{
      relativePath: WHITEBOARD_PROJECT_MANIFEST_FILENAME,
      contents: JSON.stringify({ ...manifest, revision: 1, marker: 'second' }),
    }])

    const results = await Promise.all([first, second])
    expect(results.map((result) => result.status).sort()).toEqual(['failed', 'success'])
    expect(JSON.parse(host.files.get(WHITEBOARD_PROJECT_MANIFEST_FILENAME) ?? '{}').revision).toBe(1)
  })

  it('preserves a desktop command error while preparing project directories', async () => {
    class DirectoryFailureHost extends CasMemoryHost {
      override async createDirectory(): Promise<HostResult> {
        return {
          status: 'failed',
          error: { code: 'command-not-found', message: 'unknown command host_create_directory' },
        }
      }
    }

    const host = new DirectoryFailureHost()
    seedHost(host)

    await expect(save(host, document('Unsaved'), 1, 0)).resolves.toMatchObject({
      status: 'failed',
      stage: 'resolve-project-directory',
      code: 'command-not-found',
      errors: [{ code: 'command-not-found' }],
    })
  })

  it('does not misclassify a desktop manifest read failure as a revision conflict', async () => {
    class ReadFailureHost extends CasMemoryHost {
      override async readTextFile(_projectRoot: ProjectRootToken, relativePath: string) {
        return {
          status: 'failed' as const,
          error: { code: 'invoke-failed', message: 'desktop bridge unavailable', path: relativePath },
        }
      }
    }

    const host = new ReadFailureHost()

    await expect(save(host, document('Unsaved'), 1, 0)).resolves.toMatchObject({
      status: 'failed',
      stage: 'read-current-revision',
      code: 'invoke-failed',
      errors: [{ code: 'invoke-failed' }],
    })
  })
})

it('commits deletion of the final host board as a manifest-only CAS batch', async () => {
  const host = new CasMemoryHost()
  seedHost(host)
  const saved = await saveCurrentProjectToHost({
    host, projectRoot: PROJECT_ROOT, manifestPath: WHITEBOARD_PROJECT_MANIFEST_FILENAME,
    projectId: 'project-host', projectTitle: 'Host Project', activeBoardId: '', activeDocument: null,
    allDocuments: [], boardSummaries: [], folders: [{ id: 'folder', name: '保留文件夹', order: 0 }],
    dirtyBoardIds: [], revision: 1, expectedPreviousRevision: 0,
  })
  expect(saved.status).toBe('success')
  if (saved.status !== 'success') throw new Error(saved.message)
  expect(saved.activeBoardId).toBe('')
  expect(saved.documents).toEqual([])
  expect(host.batches[0].map(write => write.relativePath)).toEqual([WHITEBOARD_PROJECT_MANIFEST_FILENAME])
  const manifest = JSON.parse(host.files.get(WHITEBOARD_PROJECT_MANIFEST_FILENAME)!)
  expect(manifest.boards).toEqual([])
  expect(manifest.lastBoardId).toBeUndefined()
  expect(manifest.lastBoardPath).toBeUndefined()
  expect(manifest.folders[0]).toMatchObject({ id: 'folder', name: '保留文件夹' })
})
