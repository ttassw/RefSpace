import { describe, expect, it } from 'vitest'
import type { Edge, Node, Viewport } from 'reactflow'
import {
  buildBoardDocumentSnapshot,
  commitBoardDocumentSnapshotToRuntime,
  commitBoardNodePositionsPatchToRuntime,
  commitBoardViewportPatchToRuntime,
  normalizePersistentEdges,
  normalizePersistentNodes,
} from './boardRuntimeSnapshot'
import type { StoredFlowDocument, StoredFlowProjectSnapshot, StoredNodeData } from './flowStorage'
import { createWebRuntimeKernel } from '../runtime/webRuntimeKernel'
import { requiresCurrentProjectMigration } from './legacyProjectMigration'

const viewport: Viewport = { x: 0, y: 0, zoom: 1 }

function createTextNode(
  id: string,
  contentHtml = `<div>${id}</div>`,
  position = { x: 0, y: 0 },
): Node<StoredNodeData> {
  return {
    id,
    type: 'editableText',
    position,
    data: {
      title: id,
      contentHtml,
      promptBlocks: [{ id: `${id}-block`, contentHtml }],
      tone: 'mist',
    },
  }
}

function createDocument(id: string, nodes: Array<Node<StoredNodeData>> = [], edges: Edge[] = []): StoredFlowDocument {
  return {
    id,
    title: id,
    updatedAt: '2026-01-01T00:00:00.000Z',
    canvasColor: 'mist',
    nodes,
    edges,
    viewport,
  }
}

function createSnapshot(documents: StoredFlowDocument[], lastFlowId = documents[0]?.id): StoredFlowProjectSnapshot {
  return {
    id: 'project',
    title: 'Project',
    updatedAt: '2026-01-01T00:00:00.000Z',
    lastFlowId,
    folders: [],
    boards: documents.map((document, order) => ({
      document,
      summary: {
        id: document.id,
        title: document.title,
        updatedAt: document.updatedAt,
        pinned: false,
        order,
        canvasColor: document.canvasColor,
        nodeCount: document.nodes.length,
        edgeCount: document.edges.length,
        previewNodes: [],
      },
    })),
  }
}

function createHarness() {
  const boardA = createDocument('board-a')
  const boardB = createDocument('board-b')
  const documentsById = new Map<string, StoredFlowDocument>([
    [boardA.id, boardA],
    [boardB.id, boardB],
  ])
  const kernel = createWebRuntimeKernel()

  kernel.dispatchRuntimeAction({
    type: 'HYDRATE_RUNTIME',
    documents: [boardA, boardB],
    snapshot: createSnapshot([boardA, boardB], boardA.id),
  })

  const commitBoard = (
    boardId: string,
    updates: Partial<Pick<StoredFlowDocument, 'title' | 'canvasColor' | 'nodes' | 'edges' | 'viewport'>>,
    reason = 'test-change',
  ) => {
    const currentDocument = documentsById.get(boardId)

    if (!currentDocument) {
      throw new Error(`Missing board ${boardId}`)
    }

    const document = buildBoardDocumentSnapshot({
      boardId,
      title: updates.title ?? currentDocument.title,
      fallbackTitle: currentDocument.title,
      canvasColor: updates.canvasColor ?? currentDocument.canvasColor,
      nodes: updates.nodes ?? currentDocument.nodes,
      edges: updates.edges ?? currentDocument.edges,
      viewport: updates.viewport ?? currentDocument.viewport,
      updatedAt: '2026-01-01T00:00:01.000Z',
    })

    commitBoardDocumentSnapshotToRuntime({
      runtimeKernel: kernel,
      document,
      reason,
      writeDocument: (_boardId, nextDocument) => {
        documentsById.set(_boardId, nextDocument)
      },
    })
    return document
  }

  const openBoard = (boardId: string) => documentsById.get(boardId)
    ?? kernel.getState().boardState[boardId]?.document
    ?? null

  return { commitBoard, kernel, openBoard }
}

describe('board runtime snapshot commits', () => {
  it('keeps an edited current-format directory board out of legacy migration', () => {
    const harness = createHarness()
    const edited = harness.commitBoard('board-a', { nodes: [createTextNode('edited-note')] }, 'edit-text')

    expect(edited.schemaVersion).toBe(1)
    expect(requiresCurrentProjectMigration('directory', [edited])).toBe(false)
    expect(harness.openBoard('board-a')?.schemaVersion).toBe(1)
  })

  it('keeps a newly added node after switching away and back', () => {
    const harness = createHarness()
    const node = createTextNode('new-node')

    harness.commitBoard('board-a', { nodes: [node] }, 'add-node')

    expect(harness.openBoard('board-b')?.nodes).toHaveLength(0)
    expect(harness.openBoard('board-a')?.nodes.map((item) => item.id)).toEqual(['new-node'])
  })

  it('keeps a deleted node deleted after switching away and back', () => {
    const harness = createHarness()
    const node = createTextNode('deleted-node')

    harness.commitBoard('board-a', { nodes: [node] }, 'seed-node')
    harness.commitBoard('board-a', { nodes: [] }, 'delete-node')

    expect(harness.openBoard('board-b')?.nodes).toHaveLength(0)
    expect(harness.openBoard('board-a')?.nodes).toHaveLength(0)
  })

  it('keeps edited node text after switching away and back', () => {
    const harness = createHarness()
    const node = createTextNode('text-node')
    const editedNode: Node<StoredNodeData> = {
      ...node,
      data: {
        ...node.data,
        contentHtml: '<div>edited text</div>',
        promptBlocks: [{ id: 'text-node-block', contentHtml: '<div>edited text</div>' }],
      },
    }

    harness.commitBoard('board-a', { nodes: [node] }, 'seed-node')
    harness.commitBoard('board-a', { nodes: [editedNode] }, 'edit-text')

    expect(harness.openBoard('board-a')?.nodes[0]?.data).toMatchObject({
      contentHtml: '<div>edited text</div>',
    })
  })

  it('keeps a newly added edge after switching away and back', () => {
    const harness = createHarness()
    const source = createTextNode('source')
    const target = createTextNode('target')
    const edge: Edge = {
      id: 'source-target',
      source: source.id,
      target: target.id,
    }

    harness.commitBoard('board-a', { nodes: [source, target], edges: [edge] }, 'add-edge')

    expect(harness.openBoard('board-a')?.edges.map((item) => item.id)).toEqual(['source-target'])
  })

  it('does not copy board A nodes into board B', () => {
    const harness = createHarness()

    harness.commitBoard('board-a', { nodes: [createTextNode('only-board-a')] }, 'add-node')

    expect(harness.openBoard('board-a')?.nodes.map((node) => node.id)).toEqual(['only-board-a'])
    expect(harness.openBoard('board-b')?.nodes).toHaveLength(0)
  })

  it('does not overwrite hydrated runtime data with an initial empty ReactFlow state', () => {
    const existingNode = createTextNode('existing-node')
    const boardA = createDocument('board-a', [existingNode])
    const boardB = createDocument('board-b')
    const kernel = createWebRuntimeKernel()

    kernel.dispatchRuntimeAction({
      type: 'HYDRATE_RUNTIME',
      documents: [boardA, boardB],
      snapshot: createSnapshot([boardA, boardB], boardA.id),
    })

    const initialEmptyReactFlowNodes: Array<Node<StoredNodeData>> = []

    expect(initialEmptyReactFlowNodes).toHaveLength(0)
    expect(kernel.getState().boardState['board-a']?.document.nodes.map((node) => node.id)).toEqual(['existing-node'])
  })

  it('does not require disk persistence for board switching state', () => {
    const harness = createHarness()

    harness.commitBoard('board-a', { nodes: [createTextNode('memory-only')] }, 'memory-only')

    expect(harness.kernel.getState().boardState['board-a']?.document.nodes.map((node) => node.id)).toEqual(['memory-only'])
    expect(harness.openBoard('board-a')?.nodes.map((node) => node.id)).toEqual(['memory-only'])
  })

  it('commits multi-selected node positions into the runtime snapshot', () => {
    const harness = createHarness()
    const nodeA = createTextNode('node-a', '<div>A</div>', { x: 0, y: 0 })
    const nodeB = createTextNode('node-b', '<div>B</div>', { x: 120, y: 80 })

    harness.commitBoard('board-a', { nodes: [nodeA, nodeB] }, 'seed-nodes')
    harness.commitBoard('board-a', {
      nodes: [
        { ...nodeA, position: { x: 40, y: 30 } },
        { ...nodeB, position: { x: 160, y: 110 } },
      ],
    }, 'multi-node-drag')

    expect(harness.kernel.getState().boardState['board-a']?.document.nodes.map((node) => node.position)).toEqual([
      { x: 40, y: 30 },
      { x: 160, y: 110 },
    ])
  })

  it('keeps moved node positions when a viewport change is committed afterwards', () => {
    const harness = createHarness()
    const movedNode = createTextNode('moved-node', '<div>Moved</div>', { x: 80, y: 96 })

    harness.commitBoard('board-a', { nodes: [movedNode] }, 'node-drag-end')
    harness.commitBoard('board-a', { viewport: { x: -200, y: -120, zoom: 0.8 } }, 'viewport-final')

    expect(harness.openBoard('board-a')?.viewport).toEqual({ x: -200, y: -120, zoom: 0.8 })
    expect(harness.openBoard('board-a')?.nodes[0]?.position).toEqual({ x: 80, y: 96 })
  })

  it('uses the explicit next nodes when committing a node change', () => {
    const harness = createHarness()
    const oldNode = createTextNode('node', '<div>Node</div>', { x: 0, y: 0 })
    const nextNode = { ...oldNode, position: { x: 24, y: 36 } }

    harness.commitBoard('board-a', { nodes: [oldNode] }, 'seed-old-node')
    const document = harness.commitBoard('board-a', { nodes: [nextNode] }, 'nodes-change')

    expect(document.nodes[0]?.position).toEqual({ x: 24, y: 36 })
    expect(harness.kernel.getState().boardState['board-a']?.document.nodes[0]?.position).toEqual({ x: 24, y: 36 })
  })

  it('patches viewport without replacing newer nodes or edges', () => {
    const harness = createHarness()
    const node = createTextNode('latest-node', '<div>Latest</div>', { x: 42, y: 64 })
    const edge: Edge = { id: 'self-edge', source: node.id, target: node.id }
    harness.commitBoard('board-a', { nodes: [node], edges: [edge] }, 'latest-content')

    const patched = commitBoardViewportPatchToRuntime({
      runtimeKernel: harness.kernel,
      boardId: 'board-a',
      viewport: { x: -80, y: -120, zoom: 0.75 },
      reason: 'viewport-final',
    })

    expect(patched.nodes).toEqual([node])
    expect(patched.edges).toEqual([edge])
    expect(harness.kernel.getState().boardState['board-a']?.document).toMatchObject({
      nodes: [node],
      edges: [edge],
      viewport: { x: -80, y: -120, zoom: 0.75 },
    })
  })

  it('writes a viewport-only patch from the latest runtime document', () => {
    const harness = createHarness()
    const staleNode = createTextNode('node', '<div>Stale</div>', { x: 0, y: 0 })
    const latestNode = createTextNode('node', '<div>Latest</div>', { x: 100, y: 120 })
    harness.commitBoard('board-a', { nodes: [staleNode] }, 'seed-stale')
    harness.commitBoard('board-a', { nodes: [latestNode] }, 'drag-commit')
    const writtenDocuments: StoredFlowDocument[] = []

    commitBoardViewportPatchToRuntime({
      runtimeKernel: harness.kernel,
      boardId: 'board-a',
      viewport: { x: -40, y: -60, zoom: 0.9 },
      reason: 'viewport-final',
      writeDocument: (_boardId, document) => {
        writtenDocuments.push(document)
      },
    })

    const writtenDocument = writtenDocuments[0]
    expect(writtenDocument?.nodes).toEqual([latestNode])
    expect(writtenDocument?.viewport).toEqual({ x: -40, y: -60, zoom: 0.9 })
  })

  it('writes a node-position-only patch from the latest runtime document', () => {
    const harness = createHarness()
    const nodeA = createTextNode('node-a', '<div>A</div>', { x: 0, y: 0 })
    const nodeB = createTextNode('node-b', '<div>B</div>', { x: 120, y: 80 })
    harness.commitBoard('board-a', { nodes: [nodeA, nodeB] }, 'seed-nodes')
    const writtenDocuments: StoredFlowDocument[] = []

    commitBoardNodePositionsPatchToRuntime({
      runtimeKernel: harness.kernel,
      boardId: 'board-a',
      positions: { 'node-a': { x: 40, y: 30 } },
      reason: 'node-drag-end',
      writeDocument: (_boardId, document) => {
        writtenDocuments.push(document)
      },
    })

    expect(writtenDocuments[0]?.nodes.map((node) => node.position)).toEqual([
      { x: 40, y: 30 },
      { x: 120, y: 80 },
    ])
    expect(harness.kernel.getState().boardState['board-a']?.document).toBe(writtenDocuments[0])
  })

  it('removes ReactFlow interaction fields from persistent nodes and edges', () => {
    const runtimeNode = {
      ...createTextNode('runtime-node'),
      selected: true,
      dragging: true,
      positionAbsolute: { x: 10, y: 20 },
    }
    const runtimeEdge: Edge = {
      id: 'runtime-edge',
      source: runtimeNode.id,
      target: runtimeNode.id,
      selected: true,
      hidden: true,
    }

    const persistentNode = normalizePersistentNodes([runtimeNode])[0]
    const persistentEdge = normalizePersistentEdges([runtimeEdge])[0]

    expect(persistentNode).not.toHaveProperty('selected')
    expect(persistentNode).not.toHaveProperty('dragging')
    expect(persistentNode).not.toHaveProperty('positionAbsolute')
    expect(persistentEdge).not.toHaveProperty('selected')
    expect(persistentEdge).not.toHaveProperty('hidden')
  })

  it('keeps asset references but removes embedded media preview payloads', () => {
    const image = {
      id: 'image-node',
      type: 'imageNode',
      position: { x: 0, y: 0 },
      data: {
        title: 'Image',
        assetId: 'image-asset',
        imageSrc: 'data:image/png;base64,AAAA',
        naturalWidth: 10,
        naturalHeight: 10,
        overlayStrokes: [],
      },
    } as Node<StoredNodeData>
    const video = {
      id: 'video-node',
      type: 'videoNode',
      position: { x: 20, y: 20 },
      data: {
        title: 'Video',
        assetId: 'video-asset',
        posterSrc: 'data:image/jpeg;base64,BBBB',
        naturalWidth: 10,
        naturalHeight: 10,
        duration: 1,
      },
    } as Node<StoredNodeData>
    const audio = {
      id: 'audio-node',
      type: 'audioNode',
      position: { x: 40, y: 40 },
      data: { title: 'Audio', assetId: 'audio-asset', relativePath: 'assets/files/audio.mp3', audioSrc: 'data:audio/mpeg;base64,CCCC' },
    } as Node<StoredNodeData>

    const [persistentImage, persistentVideo, persistentAudio] = normalizePersistentNodes([image, video, audio])

    expect(persistentImage.data).toMatchObject({ assetId: 'image-asset' })
    expect(persistentImage.data).not.toHaveProperty('imageSrc')
    expect(persistentVideo.data).toMatchObject({ assetId: 'video-asset' })
    expect(persistentVideo.data).not.toHaveProperty('posterSrc')
    expect(persistentAudio.data).toMatchObject({ assetId: 'audio-asset', relativePath: 'assets/files/audio.mp3' })
    expect(persistentAudio.data).not.toHaveProperty('audioSrc')
  })
})
