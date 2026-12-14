import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  buildFlowProjectSnapshot,
  clearCurrentFlowProjectSnapshot,
  getDefaultFlowDocument,
  listFlowDocuments,
  parseFlowDocumentInput,
  readFlowDocument,
  readCurrentFlowProjectSnapshot,
  writeCurrentFlowProjectSnapshot,
  writeFlowDocument,
} from './flowStorage'

describe('legacy flow storage', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    localStorage.clear()
  })

  it('does not expose built-in templates as project boards', () => {
    expect(listFlowDocuments()).toEqual([])
  })

  it('keeps a previously persisted demo board out of the project list', () => {
    writeFlowDocument(getDefaultFlowDocument('character-design-map'))

    expect(listFlowDocuments()).toEqual([])
  })

  it('persists and restores a browser recovery snapshot across runtime resets', () => {
    const document = {
      ...getDefaultFlowDocument('flow-recovery'),
      title: 'Recovered draft',
    }
    const snapshot = buildFlowProjectSnapshot({
      projectId: 'project-recovery',
      projectTitle: 'Recovery Project',
      lastFlowId: document.id,
      currentDocument: document,
      summaries: [{
        id: document.id,
        title: document.title,
        updatedAt: document.updatedAt,
        pinned: false,
        order: 0,
        nodeCount: document.nodes.length,
        edgeCount: document.edges.length,
        previewNodes: [],
      }],
      folders: [],
    })

    expect(writeCurrentFlowProjectSnapshot(snapshot)).toBe(true)
    expect(readCurrentFlowProjectSnapshot()).toMatchObject({
      id: snapshot.id,
      title: snapshot.title,
      lastFlowId: document.id,
      boards: [{
        document: {
          id: document.id,
          title: document.title,
        },
      }],
    })
    expect(clearCurrentFlowProjectSnapshot('another-project')).toBe(false)
    expect(readCurrentFlowProjectSnapshot()?.id).toBe(snapshot.id)
    expect(clearCurrentFlowProjectSnapshot(snapshot.id)).toBe(true)
    expect(readCurrentFlowProjectSnapshot()).toBeNull()
  })

  it('round trips a diagram frame, its child shape, and connection', () => {
    const document = {
      ...getDefaultFlowDocument('flow-diagram'),
      nodes: [
        { id: 'frame', type: 'groupFrame', position: { x: 0, y: 0 }, data: { title: '流程架构图', diagram: true, aiProtected: true } },
        { id: 'step', type: 'diagramNode', parentNode: 'frame', position: { x: 90, y: 170 }, data: { title: '处理', kind: 'process' } },
        { id: 'data', type: 'diagramNode', parentNode: 'frame', position: { x: 390, y: 170 }, data: { title: '结果', kind: 'data' } },
      ],
      edges: [{ id: 'edge', source: 'step', target: 'data' }],
    } as ReturnType<typeof getDefaultFlowDocument>

    writeFlowDocument(document)
    expect(readFlowDocument(document.id).nodes).toMatchObject([
      { data: { diagram: true, aiProtected: true } },
      { type: 'diagramNode', parentNode: 'frame', data: { title: '处理', kind: 'process' } },
      { type: 'diagramNode', parentNode: 'frame', data: { title: '结果', kind: 'data' } },
    ])
    expect(parseFlowDocumentInput(document.id, document)?.nodes[0].data).toMatchObject({ aiProtected: true })
    expect(parseFlowDocumentInput(document.id, document)?.nodes[1]).toMatchObject({
      type: 'diagramNode',
      data: { title: '处理', kind: 'process' },
    })
    expect(readFlowDocument(document.id).edges).toHaveLength(1)
  })
})
