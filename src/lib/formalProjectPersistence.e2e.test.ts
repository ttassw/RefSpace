import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Edge, Node } from 'reactflow'
import { createProjectInParentDirectory } from './browserProjectDirectorySafety'
import { loadProjectFromDirectory } from './projectDirectoryStorage'
import { saveCurrentProject } from './projectPersistenceService'
import {
  commitBoardNodePositionsPatchToRuntime,
  commitBoardViewportPatchToRuntime,
} from './boardRuntimeSnapshot'
import {
  createActiveSelectionDrag,
  finalizeSelectionDragNodes,
  hasSelectionDragEndSignal,
  updateActiveSelectionDrag,
} from './selectionDragInteraction'
import { reconcileSavedProjectWithRuntime } from './saveRuntimeReconciliation'
import { WHITEBOARD_BOARDS_DIRECTORY, WHITEBOARD_PROJECT_MANIFEST_FILENAME } from './projectManifestStorage'
import type { StoredFlowDocument, StoredFlowSummary, StoredImageNodeData, StoredNodeData } from './flowStorage'
import type { StoredImageAssetRecord } from './imageAssetStorage'
import { createRealE2eDirectory, NodeDirectoryHandle, type NodeFileSystemFaults } from '../test/nodeFileSystemAccess'
import { createWebRuntimeKernel } from '../runtime/webRuntimeKernel'

type Cleanup = () => Promise<void>
const cleanups: Cleanup[] = []

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()))
})

function textNode(id: string, title: string, contentHtml: string, x: number, y: number): Node<StoredNodeData> {
  return {
    id,
    type: 'editableText',
    position: { x, y },
    data: {
      title,
      contentHtml,
      promptBlocks: [{ id: `${id}-block`, contentHtml }],
      tone: 'mist',
    },
  }
}

function document(id: string, nodes: Array<Node<StoredNodeData>> = [], viewport = { x: 0, y: 0, zoom: 1 }): StoredFlowDocument {
  return {
    schemaVersion: 1,
    revision: 0,
    id,
    title: `Board ${id}`,
    updatedAt: '2026-07-10T00:00:00.000Z',
    canvasColor: 'mist',
    nodes,
    edges: [],
    viewport,
  }
}

function summary(item: StoredFlowDocument, order: number): StoredFlowSummary {
  return {
    id: item.id,
    title: item.title,
    updatedAt: item.updatedAt,
    pinned: false,
    order,
    canvasColor: item.canvasColor,
    nodeCount: item.nodes.length,
    edgeCount: item.edges.length,
    previewNodes: [],
  }
}

async function createFormalProject(faults?: NodeFileSystemFaults) {
  const temp = await createRealE2eDirectory({ faults })
  cleanups.push(temp.cleanup)
  const initialDocument = document('board-a')
  const result = await createProjectInParentDirectory({
    parentDirectoryHandle: temp.handle,
    projectName: '正式 项目 中文',
    projectId: 'project-e2e',
    initialDocument,
  })
  if (result.status !== 'success') {
    throw new Error(`Formal project creation failed: ${result.status} ${JSON.stringify('errors' in result ? result.errors : result)}`)
  }
  return {
    temp,
    initialDocument,
    projectPath: join(temp.path, '正式 项目 中文'),
    directoryHandle: result.directoryHandle,
  }
}

async function save(options: {
  directoryHandle: FileSystemDirectoryHandle
  documents: StoredFlowDocument[]
  imageAssets?: StoredImageAssetRecord[]
  activeBoardId?: string
  revision: number
  expectedPreviousRevision: number
}) {
  const activeBoardId = options.activeBoardId ?? options.documents[0].id
  const activeDocument = options.documents.find((item) => item.id === activeBoardId) ?? options.documents[0]
  return saveCurrentProject({
    directoryHandle: options.directoryHandle,
    projectId: 'project-e2e',
    projectTitle: '正式 项目 中文',
    activeBoardId,
    activeDocument,
    allDocuments: options.documents,
    folders: [],
    boardSummaries: options.documents.map(summary),
    imageAssets: options.imageAssets,
    dirtyBoardIds: options.documents.map((item) => item.id),
    revision: options.revision,
    expectedPreviousRevision: options.expectedPreviousRevision,
  })
}

describe('formal project persistence E2E', () => {
  it('creates, saves, closes, and reopens a real project without runtime fields', async () => {
    const project = await createFormalProject()
    const runtimeNode = {
      ...textNode('node-a1', '标题 A1', '<div>正式保存内容</div>', 120, 180),
      selected: true,
      dragging: false,
      positionAbsolute: { x: 120, y: 180 },
      resizing: false,
      measured: { width: 280, height: 150 },
      handleBounds: { source: [], target: [] },
    } as Node<StoredNodeData>
    const updated = { ...project.initialDocument, nodes: [runtimeNode] }
    const saved = await save({
      directoryHandle: project.directoryHandle,
      documents: [updated],
      revision: 1,
      expectedPreviousRevision: 0,
    })
    expect(saved.status).toBe('success')
    if (saved.status !== 'success') return

    const reopenedHandle = new NodeDirectoryHandle(project.projectPath) as unknown as FileSystemDirectoryHandle
    const reopened = await loadProjectFromDirectory(reopenedHandle)
    const reopenedNode = reopened.snapshot.boards[0]?.document.nodes[0]
    expect(reopened.manifest.revision).toBe(1)
    expect(reopenedNode?.id).toBe('node-a1')
    expect(reopenedNode?.data).toMatchObject({ title: '标题 A1', contentHtml: '<div>正式保存内容</div>' })

    const diskBoard = await readFile(join(project.projectPath, saved.activeBoardPath), 'utf8')
    const diskJson = JSON.parse(diskBoard) as { revision: number; document: StoredFlowDocument }
    expect(diskJson.revision).toBe(1)
    expect(diskJson.document.revision).toBe(1)
    for (const forbidden of ['selected', 'dragging', 'positionAbsolute', 'resizing', 'measured', 'handleBounds', 'internals']) {
      expect(diskBoard).not.toContain(`"${forbidden}"`)
    }
  })

  it('restores numbered review notes in order on a grouped image in a reopened project', async () => {
    const project = await createFormalProject()
    const src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP3sAAAAASUVORK5CYII='
    const asset = {
      id: 'review-asset', mimeType: 'image/png', naturalWidth: 1, naturalHeight: 1,
      createdAt: project.initialDocument.updatedAt, updatedAt: project.initialDocument.updatedAt,
      variants: { thumb: src, medium: src, full: src },
    }
    const image: Node<StoredImageNodeData> = {
      id: 'review-image', type: 'imageNode', parentNode: 'review-group', position: { x: 20, y: 60 },
      data: {
        assetId: asset.id, title: '确认界面', naturalWidth: 1, naturalHeight: 1, overlayStrokes: [],
        imageAnnotations: { borderColor: '#4b85ec', marks: [], notes: [
          { id: 'remove', text: '去掉图标。', x: 0.25, y: 0.125, width: 0, height: 0 },
          { id: 'add', text: '加一个按钮。\n文案用「确认」。', x: 0.125, y: 0.5, width: 0.25, height: 0.125 },
        ] },
      },
    }
    const group: Node<StoredNodeData> = {
      id: 'review-group', type: 'groupFrame', position: { x: 0, y: 0 }, data: { title: '参考图' },
    }
    const updated = { ...project.initialDocument, nodes: [group, image] }
    expect(await save({ directoryHandle: project.directoryHandle, documents: [updated], imageAssets: [asset],
      revision: 1, expectedPreviousRevision: 0 })).toMatchObject({ status: 'success' })

    const reopened = await loadProjectFromDirectory(new NodeDirectoryHandle(project.projectPath) as unknown as FileSystemDirectoryHandle)
    expect(reopened.snapshot.boards[0].document.nodes.find(node => node.id === image.id)).toMatchObject({
      parentNode: group.id,
      data: { assetId: asset.id, imageAnnotations: image.data.imageAnnotations },
    })
    const reopenedAsset = reopened.imageAssets.find(item => item.id === asset.id)
    expect(reopenedAsset?.mimeType).toBe(asset.mimeType)
    expect(reopenedAsset?.variants.full.split(',')[1]).toBe(src.split(',')[1])
  })

  it('persists multi-node positions, the untouched node, edges, and viewport', async () => {
    const project = await createFormalProject()
    const nodes = [
      textNode('one', 'One', '<div>One</div>', 40, 50),
      textNode('two', 'Two', '<div>Two</div>', 240, 260),
      textNode('three', 'Three', '<div>Three</div>', 500, 520),
    ]
    const edges: Edge[] = [{ id: 'one-two', source: 'one', target: 'two' }]
    const updated = {
      ...project.initialDocument,
      nodes,
      edges,
      viewport: { x: -220, y: -140, zoom: 0.72 },
    }
    const saved = await save({ directoryHandle: project.directoryHandle, documents: [updated], revision: 1, expectedPreviousRevision: 0 })
    expect(saved.status).toBe('success')

    const reopened = await loadProjectFromDirectory(new NodeDirectoryHandle(project.projectPath) as unknown as FileSystemDirectoryHandle)
    const diskDocument = reopened.snapshot.boards[0].document
    expect(diskDocument.nodes.map((node) => [node.id, node.position])).toEqual([
      ['one', { x: 40, y: 50 }],
      ['two', { x: 240, y: 260 }],
      ['three', { x: 500, y: 520 }],
    ])
    expect(diskDocument.edges.map((edge) => edge.id)).toEqual(['one-two'])
    expect(diskDocument.viewport).toEqual({ x: -220, y: -140, zoom: 0.72 })
  })

  it('keeps an onNodesChange selection drag through viewport, reconciliation, board switch, save, and reload', async () => {
    const formalProject = await createFormalProject()
    const startNodes = [
      textNode('primary', 'Primary', '<div>Primary</div>', 10, 20),
      textNode('secondary', 'Secondary', '<div>Secondary</div>', 210, 220),
      textNode('untouched', 'Untouched', '<div>Untouched</div>', 500, 520),
    ]
    const startDocument = { ...formalProject.initialDocument, nodes: startNodes }
    const kernel = createWebRuntimeKernel()
    kernel.dispatchRuntimeAction({ type: 'UPDATE_BOARD', document: startDocument, markDirty: true })
    const runtimeRevisionBeforeDrag = kernel.getState().boardState['board-a']?.revision
    const selectionDragStart = createActiveSelectionDrag({
      interactionId: 'selection-on-nodes-change',
      boardId: 'board-a',
      selectedNodeIds: ['primary', 'secondary'],
      canonicalNodes: startNodes,
      positionChanges: [
        { id: 'primary', dragging: true, position: { x: 50, y: 60 } },
        { id: 'secondary', dragging: true, position: { x: 250, y: 260 } },
      ],
    })!
    const selectionDragOverlay = updateActiveSelectionDrag(selectionDragStart, [
      { id: 'primary', dragging: true, position: { x: 90, y: 100 } },
      { id: 'secondary', dragging: true, position: { x: 260, y: 270 } },
    ])
    const endChanges = [
      { id: 'primary', dragging: false, position: null },
      { id: 'secondary', dragging: false, position: null },
    ]
    expect(hasSelectionDragEndSignal(selectionDragOverlay, endChanges)).toBe(true)
    const finalNodes = finalizeSelectionDragNodes({
      interaction: selectionDragOverlay,
      canonicalNodes: startNodes,
      anchorFinalPosition: { x: 110, y: 120 },
    })!.nodes
    let formalDocument = startDocument

    commitBoardNodePositionsPatchToRuntime({
      runtimeKernel: kernel,
      boardId: startDocument.id,
      positions: Object.fromEntries(
        finalNodes
          .filter((node) => selectionDragStart.selectedNodeIds.includes(node.id))
          .map((node) => [node.id, node.position] as const),
      ),
      reason: 'node-drag-end',
      writeDocument: (_boardId, nextDocument) => {
        formalDocument = nextDocument
      },
    })

    expect(kernel.getState().boardState['board-a']?.revision).toBe((runtimeRevisionBeforeDrag ?? 0) + 1)
    expect(formalDocument.nodes.map((node) => [node.id, node.position])).toEqual([
      ['primary', { x: 110, y: 120 }],
      ['secondary', { x: 310, y: 320 }],
      ['untouched', { x: 500, y: 520 }],
    ])

    commitBoardViewportPatchToRuntime({
      runtimeKernel: kernel,
      boardId: 'board-a',
      viewport: { x: -100, y: -80, zoom: 0.8 },
      reason: 'viewport-final',
      writeDocument: (_boardId, nextDocument) => {
        formalDocument = nextDocument
      },
    })
    expect(formalDocument.nodes.map((node) => node.position)).toEqual([
      { x: 110, y: 120 },
      { x: 310, y: 320 },
      { x: 500, y: 520 },
    ])

    commitBoardViewportPatchToRuntime({
      runtimeKernel: kernel,
      boardId: 'board-a',
      viewport: { x: -130, y: -90, zoom: 1.15 },
      reason: 'viewport-final',
      writeDocument: (_boardId, nextDocument) => {
        formalDocument = nextDocument
      },
    })
    expect(formalDocument.nodes.map((node) => node.position)).toEqual([
      { x: 110, y: 120 },
      { x: 310, y: 320 },
      { x: 500, y: 520 },
    ])

    const staleSaveResult = {
      id: 'project-e2e',
      title: '正式 项目 中文',
      updatedAt: '2026-07-10T00:00:00.000Z',
      folders: [],
      boards: [{ document: startDocument, summary: summary(startDocument, 0) }],
    }
    const reconciled = reconcileSavedProjectWithRuntime({
      savedProject: staleSaveResult,
      savedBoardIds: ['board-a'],
      boardRevisionsAtSaveStart: { 'board-a': runtimeRevisionBeforeDrag ?? 0 },
      currentBoardState: kernel.getState().boardState,
    })
    expect(reconciled.project.boards[0]?.document.nodes.map((node) => node.position)).toEqual([
      { x: 110, y: 120 },
      { x: 310, y: 320 },
      { x: 500, y: 520 },
    ])

    const boardB = document('board-b', [textNode('board-b-node', 'Board B', '<div>B</div>', 5, 6)])
    kernel.dispatchRuntimeAction({ type: 'UPDATE_BOARD', document: boardB, markDirty: true })
    expect(kernel.getState().boardState['board-a']?.document.nodes.map((node) => node.position)).toEqual([
      { x: 110, y: 120 },
      { x: 310, y: 320 },
      { x: 500, y: 520 },
    ])

    await expect(save({
      directoryHandle: formalProject.directoryHandle,
      documents: [formalDocument, boardB],
      activeBoardId: 'board-a',
      revision: 1,
      expectedPreviousRevision: 0,
    })).resolves.toMatchObject({ status: 'success' })
    expect(formalDocument.nodes[0]?.position).toEqual({ x: 110, y: 120 })

    const reopened = await loadProjectFromDirectory(
      new NodeDirectoryHandle(formalProject.projectPath) as unknown as FileSystemDirectoryHandle,
    )
    expect(reopened.snapshot.boards[0]?.document.nodes.map((node) => [node.id, node.position])).toEqual([
      ['primary', { x: 110, y: 120 }],
      ['secondary', { x: 310, y: 320 }],
      ['untouched', { x: 500, y: 520 }],
    ])
  })

  it('persists rapid edits across three boards in one formal save', async () => {
    const project = await createFormalProject()
    const boardA = { ...project.initialDocument, nodes: [textNode('a1', 'A1 updated', '<div>A</div>', 10, 20)] }
    const boardB = document('board-b', [textNode('b1', 'B1', '<div>B</div>', 30, 40)])
    const boardC = document('board-c', [], { x: -90, y: 45, zoom: 1.2 })
    const saved = await save({
      directoryHandle: project.directoryHandle,
      documents: [boardA, boardB, boardC],
      activeBoardId: boardA.id,
      revision: 1,
      expectedPreviousRevision: 0,
    })
    expect(saved.status).toBe('success')

    const reopened = await loadProjectFromDirectory(new NodeDirectoryHandle(project.projectPath) as unknown as FileSystemDirectoryHandle)
    expect(reopened.snapshot.boards.map((board) => board.document.id).sort()).toEqual(['board-a', 'board-b', 'board-c'])
    expect(reopened.snapshot.boards.find((board) => board.document.id === 'board-a')?.document.nodes[0]?.data).toMatchObject({ title: 'A1 updated' })
    expect(reopened.snapshot.boards.find((board) => board.document.id === 'board-b')?.document.nodes[0]?.id).toBe('b1')
    expect(reopened.snapshot.boards.find((board) => board.document.id === 'board-c')?.document.viewport).toEqual({ x: -90, y: 45, zoom: 1.2 })
  })

  it('serializes overlapping real saves and leaves the newest revision on disk', async () => {
    let delayWrites = false
    const project = await createFormalProject({
      writeDelayMs: 20,
      failWrite: () => false,
    })
    delayWrites = true
    expect(delayWrites).toBe(true)
    const revisionOne = { ...project.initialDocument, nodes: [textNode('a', 'Revision 1', '<div>one</div>', 0, 0)] }
    const revisionTwo = { ...project.initialDocument, nodes: [textNode('a', 'Revision 2', '<div>two</div>', 20, 30)] }
    const first = save({ directoryHandle: project.directoryHandle, documents: [revisionOne], revision: 1, expectedPreviousRevision: 0 })
    const second = save({ directoryHandle: project.directoryHandle, documents: [revisionTwo], revision: 2, expectedPreviousRevision: 1 })
    await expect(first).resolves.toMatchObject({ status: 'success' })
    await expect(second).resolves.toMatchObject({ status: 'success' })

    const reopened = await loadProjectFromDirectory(new NodeDirectoryHandle(project.projectPath) as unknown as FileSystemDirectoryHandle)
    expect(reopened.manifest.revision).toBe(2)
    expect(reopened.snapshot.boards[0].document.nodes[0]?.data).toMatchObject({ title: 'Revision 2' })
  })

  it('rejects stale expected revisions using compare-and-swap', async () => {
    const project = await createFormalProject()
    let current = project.initialDocument
    for (let revision = 1; revision <= 5; revision += 1) {
      current = { ...current, title: `Revision ${revision}` }
      await expect(save({
        directoryHandle: project.directoryHandle,
        documents: [current],
        revision,
        expectedPreviousRevision: revision - 1,
      })).resolves.toMatchObject({ status: 'success' })
    }

    await expect(save({ directoryHandle: project.directoryHandle, documents: [current], revision: 6, expectedPreviousRevision: 5 }))
      .resolves.toMatchObject({ status: 'success' })
    await expect(save({ directoryHandle: project.directoryHandle, documents: [current], revision: 6, expectedPreviousRevision: 5 }))
      .resolves.toMatchObject({ status: 'failed', stage: 'revision-conflict' })
    await expect(save({ directoryHandle: project.directoryHandle, documents: [current], revision: 7, expectedPreviousRevision: 6 }))
      .resolves.toMatchObject({ status: 'success' })
  })

  it('loads a legacy project without version fields as revision zero and migrates it on save', async () => {
    const project = await createFormalProject()
    const manifestPath = join(project.projectPath, WHITEBOARD_PROJECT_MANIFEST_FILENAME)
    const legacyManifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, unknown> & {
      boards: Array<{ path: string }>
    }
    delete legacyManifest.schemaVersion
    delete legacyManifest.revision
    delete legacyManifest.persistenceProtocol
    await writeFile(manifestPath, JSON.stringify(legacyManifest, null, 2))

    const boardPath = join(project.projectPath, legacyManifest.boards[0].path)
    const legacyBoard = JSON.parse(await readFile(boardPath, 'utf8')) as Record<string, unknown> & {
      document: Record<string, unknown>
    }
    delete legacyBoard.schemaVersion
    delete legacyBoard.revision
    delete legacyBoard.document.schemaVersion
    delete legacyBoard.document.revision
    await writeFile(boardPath, JSON.stringify(legacyBoard, null, 2))

    const legacyLoaded = await loadProjectFromDirectory(
      new NodeDirectoryHandle(project.projectPath) as unknown as FileSystemDirectoryHandle,
    )
    expect(legacyLoaded.manifest).toMatchObject({ schemaVersion: 1, revision: 0 })
    expect(legacyLoaded.snapshot.boards[0].document).toMatchObject({ schemaVersion: 1, revision: 0 })

    await expect(save({
      directoryHandle: project.directoryHandle,
      documents: [legacyLoaded.snapshot.boards[0].document],
      revision: 1,
      expectedPreviousRevision: 0,
    })).resolves.toMatchObject({ status: 'success' })

    expect(JSON.parse(await readFile(manifestPath, 'utf8'))).toMatchObject({ schemaVersion: 1, revision: 1 })
    expect(JSON.parse(await readFile(boardPath, 'utf8'))).toMatchObject({ schemaVersion: 1, revision: 1 })
  })

  it('opens a pre-transaction project with older clean-board revisions and normalizes it on save', async () => {
    const project = await createFormalProject()
    const boardA = { ...project.initialDocument, nodes: [textNode('legacy-a', 'Legacy A', '<div>A</div>', 0, 0)] }
    const boardB = document('board-b', [textNode('legacy-b', 'Legacy B', '<div>B</div>', 20, 20)])
    await expect(save({
      directoryHandle: project.directoryHandle,
      documents: [boardA, boardB],
      revision: 1,
      expectedPreviousRevision: 0,
    })).resolves.toMatchObject({ status: 'success' })

    const manifestPath = join(project.projectPath, WHITEBOARD_PROJECT_MANIFEST_FILENAME)
    const legacyManifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, unknown> & {
      boards: Array<{ id: string; path: string }>
    }
    delete legacyManifest.persistenceProtocol
    legacyManifest.revision = 3
    await writeFile(manifestPath, JSON.stringify(legacyManifest, null, 2))

    const boardAPath = legacyManifest.boards.find((board) => board.id === 'board-a')?.path
    if (!boardAPath) throw new Error('Board A path missing')
    const boardAFilePath = join(project.projectPath, boardAPath)
    const boardAFile = JSON.parse(await readFile(boardAFilePath, 'utf8')) as {
      revision: number
      document: StoredFlowDocument
    }
    boardAFile.revision = 3
    boardAFile.document.revision = 3
    await writeFile(boardAFilePath, JSON.stringify(boardAFile, null, 2))

    const legacyLoaded = await loadProjectFromDirectory(
      new NodeDirectoryHandle(project.projectPath) as unknown as FileSystemDirectoryHandle,
    )
    expect(legacyLoaded.manifest.revision).toBe(3)
    expect(legacyLoaded.snapshot.boards.map((board) => board.document.revision).sort()).toEqual([1, 3])

    const loadedDocuments = legacyLoaded.snapshot.boards.map((board) => board.document)
    await expect(save({
      directoryHandle: new NodeDirectoryHandle(project.projectPath) as unknown as FileSystemDirectoryHandle,
      documents: loadedDocuments,
      revision: 4,
      expectedPreviousRevision: 3,
    })).resolves.toMatchObject({ status: 'success' })

    const normalized = await loadProjectFromDirectory(
      new NodeDirectoryHandle(project.projectPath) as unknown as FileSystemDirectoryHandle,
    )
    expect(normalized.manifest).toMatchObject({ revision: 4, persistenceProtocol: 'transaction-v1' })
    expect(normalized.snapshot.boards.map((board) => board.document.revision)).toEqual([4, 4])
  })

  it('rejects a document that cannot be serialized without advancing disk revision', async () => {
    const project = await createFormalProject()
    const node = textNode('circular', 'Circular', '<div>invalid</div>', 0, 0)
    ;(node.data as StoredNodeData & { circular?: unknown }).circular = node.data
    const updated = { ...project.initialDocument, nodes: [node] }

    await expect(save({
      directoryHandle: project.directoryHandle,
      documents: [updated],
      revision: 1,
      expectedPreviousRevision: 0,
    })).resolves.toMatchObject({ status: 'failed', stage: 'stage-boards' })

    const manifest = JSON.parse(await readFile(join(project.projectPath, WHITEBOARD_PROJECT_MANIFEST_FILENAME), 'utf8'))
    expect(manifest.revision).toBe(0)
  })

  it('fails closed when a persisted revision field is malformed', async () => {
    const project = await createFormalProject()
    const manifestPath = join(project.projectPath, WHITEBOARD_PROJECT_MANIFEST_FILENAME)
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, unknown>
    await writeFile(manifestPath, JSON.stringify({ ...manifest, revision: '0' }))

    await expect(save({
      directoryHandle: project.directoryHandle,
      documents: [project.initialDocument],
      revision: 1,
      expectedPreviousRevision: 0,
    })).resolves.toMatchObject({ status: 'failed', stage: 'read-current-revision' })
  })

  it('keeps disk and memory recoverable after write failure, rename failure, and damaged manifest', async () => {
    let failWrite = false
    let failRename = false
    const project = await createFormalProject({
      failWrite: (path) => failWrite && path.endsWith('.board.json'),
      failRename: (path) => failRename && path.endsWith('.board.json'),
    })
    const updated = { ...project.initialDocument, nodes: [textNode('recovered', 'Recovered', '<div>ok</div>', 1, 2)] }

    failWrite = true
    await expect(save({ directoryHandle: project.directoryHandle, documents: [updated], revision: 1, expectedPreviousRevision: 0 }))
      .resolves.toMatchObject({ status: 'failed', stage: 'write-active-board' })
    failWrite = false
    await loadProjectFromDirectory(new NodeDirectoryHandle(project.projectPath) as unknown as FileSystemDirectoryHandle)
    failRename = true
    await expect(save({ directoryHandle: project.directoryHandle, documents: [updated], revision: 1, expectedPreviousRevision: 0 }))
      .resolves.toMatchObject({ status: 'failed', stage: 'write-active-board' })
    failRename = false
    await loadProjectFromDirectory(new NodeDirectoryHandle(project.projectPath) as unknown as FileSystemDirectoryHandle)
    const temporaryFiles = await readdir(join(project.projectPath, WHITEBOARD_BOARDS_DIRECTORY))
    expect(temporaryFiles.filter((name) => name.endsWith('.tmp'))).toEqual([])
    await expect(save({ directoryHandle: project.directoryHandle, documents: [updated], revision: 1, expectedPreviousRevision: 0 }))
      .resolves.toMatchObject({ status: 'success' })

    await writeFile(join(project.projectPath, WHITEBOARD_PROJECT_MANIFEST_FILENAME), '{ damaged json')
    await expect(save({ directoryHandle: project.directoryHandle, documents: [updated], revision: 2, expectedPreviousRevision: 1 }))
      .resolves.toMatchObject({ status: 'failed', stage: 'read-current-revision' })
  })
})
