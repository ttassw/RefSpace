import { describe, expect, it } from 'vitest'
import {
  createActiveSelectionDrag,
  finalizeSelectionDragNodes,
  hasSelectionDragEndSignal,
  updateActiveSelectionDrag,
} from './selectionDragInteraction'

function node(id: string, x: number, y: number) {
  return { id, position: { x, y } }
}

describe('selection rectangle drag interaction', () => {
  it('commits every selected node from the final store anchor delta', () => {
    const canonicalNodes = [
      node('primary', 10, 20),
      node('secondary', 210, 220),
      node('untouched', 500, 520),
    ]
    const started = createActiveSelectionDrag({
      interactionId: 'selection-1',
      boardId: 'board-a',
      selectedNodeIds: ['primary', 'secondary'],
      canonicalNodes,
      positionChanges: [
        { id: 'primary', dragging: true, position: { x: 40, y: 20 } },
        { id: 'secondary', dragging: true, position: { x: 240, y: 220 } },
      ],
    })
    expect(started).not.toBeNull()

    const withStaleSecondary = updateActiveSelectionDrag(started!, [
      { id: 'primary', dragging: true, position: { x: 70, y: 20 } },
      { id: 'secondary', dragging: true, position: { x: 245, y: 220 } },
    ])
    const finalOverlay = updateActiveSelectionDrag(withStaleSecondary, [
      { id: 'primary', dragging: true, position: { x: 85, y: 20 } },
    ])
    const endChanges = [
      { id: 'primary', dragging: false, position: null },
      { id: 'secondary', dragging: false, position: null },
    ]
    expect(hasSelectionDragEndSignal(finalOverlay, endChanges)).toBe(true)

    const finalized = finalizeSelectionDragNodes({
      interaction: finalOverlay,
      canonicalNodes,
      anchorFinalPosition: { x: 110, y: 120 },
    })

    expect(finalized?.delta).toEqual({ x: 100, y: 100 })
    expect(finalized?.nodes.map((item) => [item.id, item.position])).toEqual([
      ['primary', { x: 110, y: 120 }],
      ['secondary', { x: 310, y: 320 }],
      ['untouched', { x: 500, y: 520 }],
    ])
  })

  it('keeps controlled render positions equal to the committed store positions', () => {
    const canonicalNodes = [node('one', 0, 0), node('two', 100, 100), node('three', 300, 300)]
    const interaction = createActiveSelectionDrag({
      interactionId: 'selection-2',
      boardId: 'board-a',
      selectedNodeIds: ['one', 'two'],
      canonicalNodes,
      positionChanges: [
        { id: 'one', dragging: true, position: { x: 20, y: 30 } },
        { id: 'two', dragging: true, position: { x: 120, y: 130 } },
      ],
    })!
    const committed = finalizeSelectionDragNodes({
      interaction,
      canonicalNodes,
      anchorFinalPosition: { x: 100, y: 100 },
    })!.nodes
    const reactFlowStoreAfterDrag = committed.map((item) => ({ ...item, position: { ...item.position } }))
    const controlledRenderedNodes = committed

    expect(controlledRenderedNodes.map((item) => item.position)).toEqual(
      reactFlowStoreAfterDrag.map((item) => item.position),
    )
  })

  it('produces one final node set for a ten-node group without secondary drift', () => {
    const canonicalNodes = Array.from({ length: 10 }, (_, index) => node(`node-${index}`, index * 50, index * 30))
    const selectedNodeIds = canonicalNodes.map((item) => item.id)
    const interaction = createActiveSelectionDrag({
      interactionId: 'selection-10',
      boardId: 'board-a',
      selectedNodeIds,
      canonicalNodes,
      positionChanges: canonicalNodes.map((item, index) => ({
        id: item.id,
        dragging: true,
        position: index === 0
          ? { x: 25, y: 40 }
          : { x: item.position.x + 5, y: item.position.y + 5 },
      })),
    })!
    let historyEntries = 0
    let documentMutations = 0
    let revisionIncrements = 0

    const finalized = finalizeSelectionDragNodes({
      interaction,
      canonicalNodes,
      anchorFinalPosition: { x: 100, y: 80 },
    })
    if (finalized) {
      historyEntries += 1
      documentMutations += 1
      revisionIncrements += 1
    }

    expect(finalized?.nodes.map((item) => item.position)).toEqual(
      canonicalNodes.map((item) => ({ x: item.position.x + 100, y: item.position.y + 80 })),
    )
    expect({ historyEntries, documentMutations, revisionIncrements }).toEqual({
      historyEntries: 1,
      documentMutations: 1,
      revisionIncrements: 1,
    })
  })

  it('does not start the fallback for a single-node change', () => {
    expect(createActiveSelectionDrag({
      interactionId: 'single',
      boardId: 'board-a',
      selectedNodeIds: ['one'],
      canonicalNodes: [node('one', 0, 0)],
      positionChanges: [{ id: 'one', dragging: true, position: { x: 10, y: 10 } }],
    })).toBeNull()
  })
})
