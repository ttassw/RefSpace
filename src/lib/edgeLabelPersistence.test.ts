import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Edge, Node } from 'reactflow'
import {
  parseBoardFileContent,
  readBoardDocumentFile,
  serializeBoardDocumentFile,
  WHITEBOARD_BOARD_FILE_FORMAT,
  WHITEBOARD_BOARD_SCHEMA_VERSION,
  writeBoardDocumentFile,
} from './boardFileStorage'
import { buildBoardDocumentSnapshot, normalizePersistentEdges } from './boardRuntimeSnapshot'
import { readFlowDocument, writeFlowDocument, type StoredFlowDocument, type StoredNodeData } from './flowStorage'
import { createRealE2eDirectory } from '../test/nodeFileSystemAccess'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  localStorage.clear()
  await Promise.all(cleanups.splice(0).map(cleanup => cleanup()))
})

// Keep this storage contract identical in the independent macOS and Windows/Web products.
function fixture() {
  const nodes: Array<Node<StoredNodeData>> = [
    { id: 'source', type: 'diagramNode', position: { x: 10, y: 20 }, data: { title: '检查', kind: 'decision' } },
    { id: 'target', type: 'diagramNode', position: { x: 280, y: 20 }, data: { title: '制作', kind: 'process' } },
  ]
  const expectedEdges: Edge[] = [
    { id: 'existing', source: 'source', target: 'target', sourceHandle: 'bottom-source', targetHandle: 'top-target', type: 'default', label: '基础合入后' },
    { id: 'new', source: 'source', target: 'target', sourceHandle: 'right-source', targetHandle: 'left-target', type: 'smoothstep', label: '审核通过 & <下一步>', style: { strokeWidth: 2.4 } },
    { id: 'cleared', source: 'target', target: 'source', sourceHandle: 'bottom-source', targetHandle: 'left-target', type: 'straight', label: '' },
    { id: 'unlabelled', source: 'target', target: 'source', sourceHandle: 'right-source', targetHandle: 'top-target', type: 'default' },
  ]
  const edges = expectedEdges.map(edge => ({ ...edge, selected: true, hidden: true }))
  const document: StoredFlowDocument = {
    schemaVersion: 1, revision: 8, id: 'edge-label-board', title: '连线说明存储回归', updatedAt: '2026-11-03T00:00:00.000Z',
    nodes, edges, viewport: { x: 20, y: 30, zoom: 0.8 },
  }
  return { document, expectedEdges }
}

function expectEdgeContract(document: StoredFlowDocument, expectedEdges: Edge[]) {
  expect(document.edges).toEqual(expectedEdges)
  expect(document.edges.find(edge => edge.id === 'cleared')).toHaveProperty('label', '')
  expect(document.edges.find(edge => edge.id === 'unlabelled')).not.toHaveProperty('label')
  for (const edge of document.edges) {
    expect(edge).not.toHaveProperty('selected')
    expect(edge).not.toHaveProperty('hidden')
  }
}

describe('formal edge description persistence', () => {
  it('round trips runtime-normalized descriptions through an actual board file and browser recovery storage', async () => {
    const { document, expectedEdges } = fixture()
    const original = structuredClone(document)
    const snapshot = buildBoardDocumentSnapshot({
      boardId: document.id, title: document.title, fallbackTitle: 'Untitled', canvasColor: document.canvasColor,
      nodes: document.nodes, edges: document.edges, viewport: document.viewport, updatedAt: document.updatedAt,
    })
    snapshot.revision = document.revision
    expectEdgeContract(snapshot, expectedEdges)
    const temporaryDirectory = await createRealE2eDirectory()
    cleanups.push(temporaryDirectory.cleanup)
    await writeBoardDocumentFile(temporaryDirectory.handle, 'boards/连线说明.board.json', snapshot)
    const storedText = await readFile(join(temporaryDirectory.path, 'boards', '连线说明.board.json'), 'utf8')
    expect(JSON.parse(storedText)).toMatchObject({
      format: WHITEBOARD_BOARD_FILE_FORMAT, schemaVersion: WHITEBOARD_BOARD_SCHEMA_VERSION, revision: 8,
    })
    // Windows separators use the same formal read chain, which invokes parseFlowDocumentInput.
    const reopened = await readBoardDocumentFile(temporaryDirectory.handle, 'boards\\连线说明.board.json')
    expectEdgeContract(reopened, expectedEdges)
    expect(reopened.id).toBe(document.id); expect(reopened.revision).toBe(8)
    expect(reopened.viewport).toEqual(document.viewport)
    writeFlowDocument(reopened)
    expectEdgeContract(readFlowDocument(document.id), expectedEdges)
    expect(document).toEqual(original)
  })

  it('also strips transient selection when the formal serializer receives an unnormalized runtime document', () => {
    const { document, expectedEdges } = fixture()
    const original = structuredClone(document)
    const normalized = normalizePersistentEdges(document.edges)
    expect(normalized).toEqual(expectedEdges)
    const encoded = serializeBoardDocumentFile(document)
    const reopened = parseBoardFileContent('boards/edge-labels.board.json', encoded)
    expectEdgeContract(reopened, expectedEdges)
    expect(JSON.parse(encoded).document.edges).toEqual(expectedEdges)
    expect(document).toEqual(original)
  })
})
