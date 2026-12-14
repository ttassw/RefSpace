import { describe, expect, it } from 'vitest'
import type { Node } from 'reactflow'
import {
  applyDragOverlay,
  finalizeDragInteraction,
  mergeDragInteractionNodePositions,
} from '../lib/dragInteraction'

describe('FlowBoardPage drag position merge', () => {
  it('does not overwrite inferred multi-selection positions with stale live node positions', () => {
    const dragInteraction = {
      nodeIds: ['primary', 'secondary'],
      primaryNodeId: 'primary',
      nodeStartPositions: {
        primary: { x: 0, y: 0 },
        secondary: { x: 100, y: 100 },
      },
      nodePositions: {
        primary: { x: 20, y: 30 },
        secondary: { x: 120, y: 130 },
      },
    }
    const liveNodes = [
      { id: 'primary', position: { x: 20, y: 30 }, data: {} },
      { id: 'secondary', position: { x: 100, y: 100 }, data: {} },
    ] as Array<Node>

    expect(mergeDragInteractionNodePositions(dragInteraction, liveNodes)?.nodePositions).toEqual({
      primary: { x: 20, y: 30 },
      secondary: { x: 120, y: 130 },
    })
  })

  it('still fills missing tracked positions from live nodes', () => {
    const dragInteraction = {
      nodeIds: ['primary'],
      primaryNodeId: 'primary',
      nodeStartPositions: {
        primary: { x: 0, y: 0 },
      },
      nodePositions: {},
    }
    const liveNodes = [
      { id: 'primary', position: { x: 40, y: 50 }, data: {} },
    ] as Array<Node>

    expect(mergeDragInteractionNodePositions(dragInteraction, liveNodes)?.nodePositions).toEqual({
      primary: { x: 40, y: 50 },
    })
  })

  it('infers missing multi-selection positions from the primary node delta before using stale live nodes', () => {
    const dragInteraction = {
      nodeIds: ['primary', 'secondary'],
      primaryNodeId: 'primary',
      nodeStartPositions: {
        primary: { x: 0, y: 0 },
        secondary: { x: 100, y: 100 },
      },
      nodePositions: {
        primary: { x: 20, y: 30 },
      },
    }
    const liveNodes = [
      { id: 'primary', position: { x: 20, y: 30 }, data: {} },
      { id: 'secondary', position: { x: 100, y: 100 }, data: {} },
    ] as Array<Node>

    expect(mergeDragInteractionNodePositions(dragInteraction, liveNodes)?.nodePositions).toEqual({
      primary: { x: 20, y: 30 },
      secondary: { x: 120, y: 130 },
    })
  })

  it('applies the final drag position over an earlier node position', () => {
    const nodes = [
      { id: 'node', position: { x: 10, y: 10 }, data: {} },
    ] as Array<Node>

    expect(applyDragOverlay(nodes, {
      nodeIds: ['node'],
      primaryNodeId: 'node',
      nodeStartPositions: {
        node: { x: 0, y: 0 },
      },
      nodePositions: {
        node: { x: 30, y: 40 },
      },
    })[0]?.position).toEqual({ x: 30, y: 40 })
  })

  it('commits every node selected at drag start from the primary final delta', () => {
    const nodes = [
      { id: 'primary', position: { x: 10, y: 20 }, data: {} },
      { id: 'secondary', position: { x: 110, y: 220 }, data: {} },
      { id: 'untouched', position: { x: 500, y: 600 }, data: {} },
    ] as Array<Node>
    const finalized = finalizeDragInteraction({
      nodeIds: ['primary', 'secondary'],
      primaryNodeId: 'primary',
      nodeStartPositions: {
        primary: { x: 10, y: 20 },
        secondary: { x: 110, y: 220 },
      },
      nodePositions: {
        primary: { x: 80, y: 90 },
        secondary: { x: 110, y: 220 },
      },
    }, {
      id: 'primary',
      position: { x: 110, y: 120 },
    })

    expect(finalized?.nodePositions).toEqual({
      primary: { x: 110, y: 120 },
      secondary: { x: 210, y: 320 },
    })
    expect(applyDragOverlay(nodes, finalized).map((node) => [node.id, node.position])).toEqual([
      ['primary', { x: 110, y: 120 }],
      ['secondary', { x: 210, y: 320 }],
      ['untouched', { x: 500, y: 600 }],
    ])
  })

  it('scans the source once for a multi-selection instead of finding each node separately', () => {
    const primary = { id: 'primary', position: { x: 10, y: 20 }, data: {} }
    const secondary = { id: 'secondary', position: { x: 110, y: 220 }, data: {} }
    const untouched = { id: 'untouched', position: { x: 500, y: 600 }, data: {} }
    const nodes = [primary, secondary, untouched] as Array<Node>
    nodes.findIndex = () => {
      throw new Error('multi-selection overlay must not call findIndex')
    }

    const result = applyDragOverlay(nodes, {
      nodeIds: ['primary', 'secondary'],
      nodePositions: {
        primary: { x: 30, y: 40 },
        secondary: { x: 130, y: 240 },
      },
    })

    expect(result.map((node) => node.position)).toEqual([
      { x: 30, y: 40 },
      { x: 130, y: 240 },
      { x: 500, y: 600 },
    ])
    expect(result[2]).toBe(untouched)
  })
})
