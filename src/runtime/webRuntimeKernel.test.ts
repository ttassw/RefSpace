import { describe, expect, it } from 'vitest'
import type { StoredFlowDocument, StoredFlowProjectSnapshot } from '../lib/flowStorage'
import flowEditorSource from '../pages/FlowEditor.tsx?raw'
import kernelSource from './webRuntimeKernel.ts?raw'
import { createWebRuntimeKernel } from './webRuntimeKernel'

const document: StoredFlowDocument = {
  id: 'flow-test',
  title: 'Test board',
  updatedAt: '2026-06-21T00:00:00.000Z',
  canvasColor: 'mist',
  nodes: [],
  edges: [],
  viewport: { x: 0, y: 0, zoom: 1 },
}

const snapshot: StoredFlowProjectSnapshot = {
  id: 'project-test',
  title: 'Project Test',
  updatedAt: '2026-06-21T00:00:00.000Z',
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
}

describe('web runtime kernel', () => {
  it('is the single source for project state transitions', () => {
    const kernel = createWebRuntimeKernel()

    kernel.dispatchRuntimeAction({
      type: 'HYDRATE_RUNTIME',
      documents: [document],
      snapshot,
    })

    expect(kernel.getState()).toMatchObject({
      projectId: snapshot.id,
      boardId: document.id,
      status: 'loaded',
      revision: 1,
    })
    expect(kernel.getState().boardState[document.id]?.document).toEqual(document)
    expect(kernel.getState().boardState[document.id]?.document).not.toBe(document)
    expect(kernel.getState().projectSnapshot).toEqual(snapshot)
    expect(kernel.getState().projectSnapshot).not.toBe(snapshot)
  })

  it('does not import or call persistence/runtime write APIs', () => {
    expect(kernelSource).not.toContain('writeFlowDocument')
    expect(kernelSource).not.toContain('writeCurrentFlowProjectSnapshot')
    expect(kernelSource).not.toContain('setFlowDocument')
    expect(kernelSource).not.toContain('markFlowDocumentSaved')
    expect(kernelSource).not.toContain('localStorage')
    expect(kernelSource).not.toContain('indexedDB')
  })

  it('prevents reentrant duplicate state writes', () => {
    const kernel = createWebRuntimeKernel()
    const original = kernel.getState()

    expect(() => {
      kernel.dispatchRuntimeAction({
        type: 'UPDATE_BOARD',
        document,
      })
    }).not.toThrow()
    expect(kernel.getState()).not.toBe(original)
  })

  it('freezes project state snapshots deeply', () => {
    const kernel = createWebRuntimeKernel()

    kernel.dispatchRuntimeAction({
      type: 'HYDRATE_RUNTIME',
      documents: [document],
      snapshot,
    })

    const state = kernel.getState()

    expect(Object.isFrozen(state)).toBe(true)
    expect(Object.isFrozen(state.projectSnapshot)).toBe(true)
    expect(Object.isFrozen(state.boardState)).toBe(true)
    expect(Object.isFrozen(state.boardState[document.id])).toBe(true)
    expect(Object.isFrozen(state.boardState[document.id]?.document)).toBe(true)
    expect(Object.isFrozen(state.derived.imageAssetIds)).toBe(true)
    expect(Object.isFrozen(document)).toBe(false)
    expect(Object.isFrozen(snapshot)).toBe(false)
    expect(() => {
      ;(state as { projectId: string }).projectId = 'mutated'
    }).toThrow(TypeError)
    expect(() => {
      ;(state.boardState[document.id] as { dirty: boolean }).dirty = true
    }).toThrow(TypeError)
  })

  it('produces the same immutable snapshot for the same input', () => {
    const firstKernel = createWebRuntimeKernel()
    const secondKernel = createWebRuntimeKernel()
    const action = {
      type: 'HYDRATE_RUNTIME' as const,
      documents: [document],
      snapshot,
    }

    firstKernel.dispatchRuntimeAction(action)
    secondKernel.dispatchRuntimeAction(action)

    expect(firstKernel.getState()).toEqual(secondKernel.getState())
    expect(firstKernel.getState()).not.toBe(secondKernel.getState())
  })

  it('keeps derived asset state rebuildable from dispatched ids', () => {
    const kernel = createWebRuntimeKernel()

    kernel.dispatchRuntimeAction({
      type: 'SYNC_CACHE',
      imageAssetIds: ['image-a', 'image-b'],
      videoAssetIds: ['video-a'],
    })

    expect(kernel.getState().derived.imageAssetIds).toEqual(['image-a', 'image-b'])
    expect(kernel.getState().derived.videoAssetIds).toEqual(['video-a'])
  })

  it('updates only viewport content for UPDATE_BOARD_VIEWPORT', () => {
    const kernel = createWebRuntimeKernel()
    const boardWithContent: StoredFlowDocument = {
      ...document,
      nodes: [{
        id: 'node-a',
        type: 'editableText',
        position: { x: 100, y: 120 },
        data: {
          title: 'Node A',
          contentHtml: '<div>A</div>',
          promptBlocks: [],
          tone: 'mist',
        },
      }],
      edges: [{ id: 'edge-a', source: 'node-a', target: 'node-a' }],
    }
    kernel.dispatchRuntimeAction({ type: 'UPDATE_BOARD', document: boardWithContent })
    const before = kernel.getState().boardState[document.id]?.document
    const beforeNodes = before?.nodes
    const beforeEdges = before?.edges

    kernel.dispatchRuntimeAction({
      type: 'UPDATE_BOARD_VIEWPORT',
      boardId: document.id,
      viewport: { x: -50, y: -80, zoom: 0.75 },
      updatedAt: '2026-06-21T00:00:01.000Z',
    })

    const after = kernel.getState().boardState[document.id]?.document
    expect(after?.viewport).toEqual({ x: -50, y: -80, zoom: 0.75 })
    expect(after?.nodes).toEqual(beforeNodes)
    expect(after?.edges).toEqual(beforeEdges)
    expect(after?.nodes).toBe(beforeNodes)
    expect(after?.edges).toBe(beforeEdges)
  })

  it('patches only changed node positions without cloning untouched board content', () => {
    const kernel = createWebRuntimeKernel()
    const boardWithContent: StoredFlowDocument = {
      ...document,
      nodes: [
        {
          id: 'node-a',
          type: 'editableText',
          position: { x: 10, y: 20 },
          data: { title: 'A', contentHtml: '<div>A</div>', promptBlocks: [], tone: 'mist' },
        },
        {
          id: 'node-b',
          type: 'editableText',
          position: { x: 30, y: 40 },
          data: { title: 'B', contentHtml: '<div>B</div>', promptBlocks: [], tone: 'mist' },
        },
      ],
      edges: [{ id: 'edge-a-b', source: 'node-a', target: 'node-b' }],
    }
    kernel.dispatchRuntimeAction({ type: 'UPDATE_BOARD', document: boardWithContent })
    const beforeBoard = kernel.getState().boardState[document.id]
    const beforeNodes = beforeBoard?.document.nodes
    const beforeEdges = beforeBoard?.document.edges

    kernel.dispatchRuntimeAction({
      type: 'UPDATE_BOARD_NODE_POSITIONS',
      boardId: document.id,
      positions: { 'node-a': { x: 110, y: 120 } },
      updatedAt: '2026-07-14T00:00:01.000Z',
    })

    const afterBoard = kernel.getState().boardState[document.id]
    expect(afterBoard?.document.nodes[0]?.position).toEqual({ x: 110, y: 120 })
    expect(afterBoard?.document.nodes[1]).toBe(beforeNodes?.[1])
    expect(afterBoard?.document.edges).toBe(beforeEdges)
    expect(afterBoard?.dirty).toBe(true)
    expect(afterBoard?.revision).toBe((beforeBoard?.revision ?? 0) + 1)
  })

  it('fails closed when a node position patch targets a missing node', () => {
    const kernel = createWebRuntimeKernel()
    kernel.dispatchRuntimeAction({ type: 'UPDATE_BOARD', document })
    const before = kernel.getState()

    expect(() => kernel.dispatchRuntimeAction({
      type: 'UPDATE_BOARD_NODE_POSITIONS',
      boardId: document.id,
      positions: { missing: { x: 10, y: 20 } },
      updatedAt: '2026-07-14T00:00:01.000Z',
    })).toThrow('RUNTIME_NODE_NOT_FOUND:missing')
    expect(kernel.getState()).toBe(before)
  })

  it('keeps FlowEditor from directly calling runtime write APIs', () => {
    expect(flowEditorSource).not.toMatch(/\bwriteFlowDocument\s*\(/)
    expect(flowEditorSource).not.toMatch(/\bwriteCurrentFlowProjectSnapshot\s*\(/)
    expect(flowEditorSource).not.toMatch(/\breadCurrentFlowProjectSnapshot\s*\(/)
    expect(flowEditorSource).not.toMatch(/\bsetFlowDocument\s*\(/)
    expect(flowEditorSource).not.toMatch(/\bmarkFlowDocumentSaved\s*\(/)
  })
})

it('removes a deleted board and ignores late editor or save callbacks for its id', () => {
  const kernel = createWebRuntimeKernel()
  kernel.dispatchRuntimeAction({ type: 'HYDRATE_RUNTIME', documents: [document], snapshot })
  kernel.dispatchRuntimeAction({ type: 'UPDATE_BOARD', document })
  kernel.dispatchRuntimeAction({ type: 'DELETE_BOARD', boardId: document.id })
  expect(kernel.getState().boardState[document.id]).toBeUndefined()
  expect(kernel.getState().projectSnapshot?.boards).toEqual([])
  expect(kernel.getState().projectSnapshot?.lastFlowId).toBeUndefined()
  kernel.dispatchRuntimeAction({ type: 'UPDATE_BOARD', document })
  kernel.dispatchRuntimeAction({ type: 'SYNC_CACHE', documents: [document], snapshot })
  kernel.dispatchRuntimeAction({ type: 'APPLY_SAVE_RESULT', documents: [document], savedBoardIds: [document.id], snapshot })
  expect(kernel.getState().boardState[document.id]).toBeUndefined()
  expect(kernel.getState().projectSnapshot?.boards).toEqual([])
  kernel.dispatchRuntimeAction({ type: 'HYDRATE_RUNTIME', documents: [document], snapshot })
  expect(kernel.getState().boardState[document.id]?.document).toEqual(document)
})
