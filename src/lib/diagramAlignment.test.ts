import { describe, expect, it } from 'vitest'
import type { Node, NodeChange } from 'reactflow'
import { alignDiagramChanges } from './diagramAlignment'
import { applyDragOverlay, finalizeDragInteraction } from './dragInteraction'

const frame: Node = { id: 'frame', type: 'groupFrame', position: { x: 100, y: 200 }, width: 1000, height: 800, data: {} }
function step(id: string, x: number, y: number, parentNode = 'frame', kind = 'process'): Node {
  return { id, type: 'diagramNode', parentNode, position: { x, y }, data: { kind } }
}
function move(id: string, x: number, y: number): NodeChange {
  return { id, type: 'position', dragging: true, position: { x, y } }
}

describe('diagram alignment', () => {
  it('avoids board reads when no dragged position can be aligned', () => {
    let reads = 0
    const node = step('moving', 10, 10)
    Object.defineProperty(node, 'id', { get: () => { reads += 1; return 'moving' } })
    for (const options of [
      { changes: [move('moving', 20, 20)], draggedIds: [] },
      { changes: [], draggedIds: ['moving'] },
      { changes: [move('other', 20, 20)], draggedIds: ['moving'] },
    ]) {
      const result = alignDiagramChanges({ nodes: [node], ...options, zoom: 1 })
      expect(result.changes).toBe(options.changes)
      expect(result.positions).toEqual({})
    }
    expect(reads).toBe(0)
  })

  it('does not index unrelated nodes after recognizing a non-diagram drag', () => {
    let unrelatedReads = 0
    const unrelated = step('unrelated', 400, 200)
    Object.defineProperty(unrelated, 'id', { get: () => { unrelatedReads += 1; return 'unrelated' } })
    const changes = [move('frame', 5, 5)]
    expect(alignDiagramChanges({ nodes: [frame, unrelated], changes, draggedIds: ['frame'], zoom: 1 }).changes).toBe(changes)
    expect(unrelatedReads).toBe(0)
  })

  it('snaps centers of different-height shapes and converts guides to absolute canvas coordinates', () => {
    const aligned = alignDiagramChanges({ nodes: [frame, step('moving', 20, 40), step('target', 400, 180, 'frame', 'decision')],
      changes: [move('moving', 80, 194)], draggedIds: ['moving'], zoom: 1 })
    expect(aligned.positions.moving).toEqual({ x: 80, y: 196 })
    expect(aligned.guides).toEqual([{ axis: 'y', value: 439, start: 164, end: 706 }])
  })

  it('keeps the threshold in screen pixels when zoom changes', () => {
    const nodes = [frame, step('moving', 10, 10), step('target', 400, 200)]
    expect(alignDiagramChanges({ nodes, changes: [move('moving', 80, 213)], draggedIds: ['moving'], zoom: 0.5 }).positions.moving.y).toBe(200)
    expect(alignDiagramChanges({ nodes, changes: [move('moving', 80, 213)], draggedIds: ['moving'], zoom: 2 }).positions.moving.y).toBe(213)
  })

  it('ignores hidden nodes, nodes in other frames, and non-diagram drags', () => {
    const nodes = [frame, step('moving', 10, 10), step('other', 400, 200, 'other-frame'), { ...step('hidden', 600, 200), hidden: true }]
    const aligned = alignDiagramChanges({ nodes, changes: [move('moving', 80, 204)], draggedIds: ['moving'], zoom: 1 })
    expect(aligned.positions.moving).toEqual({ x: 80, y: 204 })
    expect(aligned.guides).toEqual([])
    const changes = [move('frame', 5, 5)]
    expect(alignDiagramChanges({ nodes, changes, draggedIds: ['frame'], zoom: 1 }).changes).toBe(changes)
  })

  it('moves a multi-selection as one unit and preserves spacing through the final drag commit', () => {
    const nodes = [frame, step('a', 20, 40), step('b', 250, 40), step('target', 600, 200)]
    const aligned = alignDiagramChanges({ nodes, changes: [move('a', 30, 204), move('b', 260, 204)], draggedIds: ['a', 'b'], zoom: 1 })
    expect(aligned.positions).toEqual({ a: { x: 30, y: 200 }, b: { x: 260, y: 200 } })
    const interaction = finalizeDragInteraction({ nodeIds: ['a', 'b'], nodePositions: aligned.positions,
      nodeStartPositions: { a: nodes[1].position, b: nodes[2].position }, primaryNodeId: 'a' }, { id: 'a', position: aligned.positions.a })
    expect(applyDragOverlay(nodes, interaction).slice(1, 3).map((node) => node.position)).toEqual([{ x: 30, y: 200 }, { x: 260, y: 200 }])
  })
})
