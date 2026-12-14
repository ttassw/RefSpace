import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Node } from 'reactflow'
import { afterEach, describe, expect, it } from 'vitest'
import { createRealE2eDirectory } from '../test/nodeFileSystemAccess'
import { createWebRuntimeKernel } from '../runtime/webRuntimeKernel'
import { readBoardDocumentFile, writeBoardDocumentFile } from './boardFileStorage'
import { buildBoardDocumentSnapshot, commitBoardDocumentSnapshotToRuntime, commitBoardNodePositionsPatchToRuntime } from './boardRuntimeSnapshot'
import { readFlowDocument, writeFlowDocument, type StoredFlowDocument, type StoredNodeData } from './flowStorage'
import { fitGroupsAroundChildren } from './groupGeometry'
import { fitImageNodeSize } from './mediaNodeBuilders'
import { createNodeDragRuntimePatch, createNodePositionHistoryPlan } from './nodePositionHistory'
import { createActiveSelectionDrag, finalizeSelectionDragNodes } from './selectionDragInteraction'

type StoredNode = Node<StoredNodeData>
const cleanups: Array<() => Promise<void>> = []

afterEach(async () => {
  localStorage.clear()
  await Promise.all(cleanups.splice(0).map(cleanup => cleanup()))
})

function image(id: string, x: number, y: number): StoredNode {
  const size = fitImageNodeSize(1000, 1000)
  return {
    id, type: 'imageNode', parentNode: 'plants', position: { x, y },
    extent: 'parent', expandParent: true, zIndex: 3,
    width: size.width, height: size.height, style: size,
    data: { title: id, assetId: `reference-${id}`, naturalWidth: 1000, naturalHeight: 1000, overlayStrokes: [] },
  }
}

function fixture(): StoredFlowDocument {
  return {
    id: 'group-geometry-board', schemaVersion: 1, revision: 12,
    title: '参考组边界回归', updatedAt: '2026-11-03T00:00:00.000Z', canvasColor: 'mist',
    viewport: { x: -20, y: 30, zoom: 0.8 },
    nodes: [
      {
        id: 'plants', type: 'groupFrame', position: { x: 100, y: 200 },
        width: 1500, height: 1000, style: { width: 1500, height: 1000 },
        data: { title: '植物', collapsed: false, expandedWidth: 1500, expandedHeight: 1000 },
      },
      image('stationary', 28, 108), image('moving-one', 900, 400), image('moving-two', 1100, 700),
    ],
    edges: [{ id: 'reference-order', source: 'stationary', target: 'moving-one', label: '场景参考' }],
  }
}

const geometry = {
  getNodeSize: (node: StoredNode) => ({
    width: typeof node.style?.width === 'number' ? node.style.width : node.width ?? 0,
    height: typeof node.style?.height === 'number' ? node.style.height : node.height ?? 0,
  }),
}

function node(nodes: StoredNode[], id: string) {
  return nodes.find(item => item.id === id)!
}

function moveTwoChildren(document: StoredFlowDocument) {
  const interaction = createActiveSelectionDrag({
    interactionId: 'selection-drag-group-regression', boardId: document.id,
    selectedNodeIds: ['moving-one', 'moving-two'], canonicalNodes: document.nodes,
    positionChanges: [{ id: 'moving-one', position: { x: 200, y: 200 }, dragging: true }],
  })!
  const finalized = finalizeSelectionDragNodes({
    interaction, canonicalNodes: document.nodes, anchorFinalPosition: { x: 200, y: 200 },
  })!
  return fitGroupsAroundChildren(finalized.nodes, ['plants'], geometry)
}

function snapshot(document: StoredFlowDocument, nodes: StoredNode[]) {
  return {
    ...buildBoardDocumentSnapshot({
      boardId: document.id, title: document.title, fallbackTitle: 'Untitled', canvasColor: document.canvasColor,
      nodes, edges: document.edges, viewport: document.viewport, updatedAt: document.updatedAt,
    }),
    revision: document.revision,
  }
}

describe('group geometry across drag history and persistence', () => {
  it('uses a complete snapshot for a selection drag that shrinks the group and commits both children once', () => {
    const document = fixture()
    const original = structuredClone(document)
    const fitted = moveTwoChildren(document)
    expect(node(fitted, 'plants')).toMatchObject({
      position: { x: 100, y: 200 }, width: 648, height: 790,
      style: { width: 648, height: 790 }, data: { expandedWidth: 648, expandedHeight: 790 },
    })
    expect(node(fitted, 'moving-one').position).toEqual({ x: 200, y: 200 })
    expect(node(fitted, 'moving-two').position).toEqual({ x: 400, y: 500 })
    expect(node(fitted, 'stationary')).toEqual(node(document.nodes, 'stationary'))
    expect(createNodePositionHistoryPlan(document.nodes, fitted)).toEqual({ kind: 'snapshot-required' })

    const kernel = createWebRuntimeKernel()
    kernel.dispatchRuntimeAction({ type: 'SYNC_CACHE', documents: [document] })
    const previousRevision = kernel.getState().boardState[document.id].revision
    const after = snapshot(document, fitted)
    const runtimeBefore = kernel.getState().boardState[document.id].document
    const patch = createNodeDragRuntimePatch(document.nodes, fitted, createNodePositionHistoryPlan(document.nodes, fitted))
    expect(patch?.resizedGroups?.map(group => group.id)).toEqual(['plants'])
    expect(Object.keys(patch!.positions).sort()).toEqual(['moving-one', 'moving-two'])
    const committed = commitBoardNodePositionsPatchToRuntime({
      runtimeKernel: kernel, boardId: document.id, ...patch!, updatedAt: after.updatedAt, reason: 'selection-drag-end',
    })
    expect(node(committed.nodes, 'stationary')).toBe(node(runtimeBefore.nodes, 'stationary'))
    expect(committed.edges).toBe(runtimeBefore.edges)
    expect(node(committed.nodes, 'plants')).not.toBe(node(fitted, 'plants'))
    const committedState = kernel.getState()
    expect(() => commitBoardNodePositionsPatchToRuntime({
      runtimeKernel: kernel, boardId: document.id, positions: { stationary: { x: 0, y: 0 } },
      resizedGroups: [{ ...node(fitted, 'plants'), parentNode: 'another-group' }], reason: 'stale-drag',
    })).toThrow('RUNTIME_GROUP_MISMATCH')
    expect(kernel.getState()).toBe(committedState)
    expect(kernel.getState().boardState[document.id]).toMatchObject({
      revision: previousRevision + 1, dirty: true, document: after,
    })
    // The full pre-drag snapshot restores the frame as well as every child; redo keeps the refitted frame.
    commitBoardDocumentSnapshotToRuntime({ runtimeKernel: kernel, document, reason: 'undo' })
    expect(kernel.getState().boardState[document.id].document).toEqual(original)
    commitBoardDocumentSnapshotToRuntime({ runtimeKernel: kernel, document: after, reason: 'redo' })
    expect(kernel.getState().boardState[document.id].document).toEqual(after)
    expect(document).toEqual(original)
  })

  it('retains position-only history for translating an already fitted whole group', () => {
    const fitted = moveTwoChildren(fixture())
    const translated = fitted.map(item => item.id === 'plants'
      ? { ...item, position: { x: item.position.x + 70, y: item.position.y + 55 } }
      : item)
    const after = fitGroupsAroundChildren(translated, ['plants'], geometry)
    expect(after).toBe(translated)
    expect(createNodePositionHistoryPlan(fitted, after)).toEqual({
      kind: 'node-positions',
      before: { plants: { x: 100, y: 200 } }, after: { plants: { x: 170, y: 255 } },
    })
    expect(node(after, 'moving-one')).toBe(node(fitted, 'moving-one'))
    expect(node(after, 'moving-two')).toBe(node(fitted, 'moving-two'))
  })

  it('keeps a detached image at its canvas position and the smaller frame through runtime, a real board file and recovery', async () => {
    const document = fixture()
    const fitted = moveTwoChildren(document)
    const released = fitted.map(item => item.id === 'moving-two'
      ? {
          ...item, parentNode: undefined, extent: undefined, expandParent: undefined, zIndex: undefined,
          position: { x: 500, y: 700 }, selected: true, positionAbsolute: { x: 500, y: 700 },
        }
      : item)
    const compact = fitGroupsAroundChildren(released, ['plants'], geometry)
    const after = snapshot(document, compact)
    const history = createNodePositionHistoryPlan(fitted, compact)
    expect(history).toEqual({ kind: 'snapshot-required' })
    expect(createNodeDragRuntimePatch(fitted, compact, history)).toBeNull()
    const kernel = createWebRuntimeKernel()
    commitBoardDocumentSnapshotToRuntime({ runtimeKernel: kernel, document: after, reason: 'ungroup-selection' })

    const directory = await createRealE2eDirectory()
    cleanups.push(directory.cleanup)
    const runtimeDocument = kernel.getState().boardState[document.id].document
    await writeBoardDocumentFile(directory.handle, 'boards/植物参考.board.json', runtimeDocument)
    const diskJson = JSON.parse(await readFile(join(directory.path, 'boards', '植物参考.board.json'), 'utf8'))
    expect(diskJson.document.nodes.find((item: StoredNode) => item.id === 'moving-two')).not.toHaveProperty('parentNode')
    const reopened = await readBoardDocumentFile(directory.handle, 'boards\\植物参考.board.json')
    writeFlowDocument(reopened)

    for (const restored of [runtimeDocument, reopened, readFlowDocument(document.id)]) {
      expect(node(restored.nodes, 'plants')).toMatchObject({
        position: { x: 100, y: 200 }, width: 448, height: 490,
        style: { width: 448, height: 490 }, data: { title: '植物', expandedWidth: 448, expandedHeight: 490 },
      })
      const image = node(restored.nodes, 'moving-two')
      expect(image.position).toEqual({ x: 500, y: 700 })
      expect(image.parentNode).toBeUndefined()
      expect(image.extent).toBeUndefined()
      expect(image.expandParent).toBeUndefined()
      expect(image.zIndex).toBeUndefined()
      expect(image).not.toHaveProperty('selected')
      expect(image).not.toHaveProperty('positionAbsolute')
      expect(node(restored.nodes, 'moving-one')).toMatchObject({ parentNode: 'plants', position: { x: 200, y: 200 } })
      expect(restored.edges).toEqual(document.edges)
      expect(restored.viewport).toEqual(document.viewport)
      expect(restored.revision).toBe(12)
    }
  })
})
