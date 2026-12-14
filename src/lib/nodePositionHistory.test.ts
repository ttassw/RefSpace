import { describe, expect, it } from 'vitest'
import { applyNodePositionHistory, createNodePositionHistoryPlan } from './nodePositionHistory'

type TestNode = {
  id: string
  position: { x: number, y: number }
  parentNode?: string
  data: { title: string }
}

function createNode(id: string, x: number, y: number): TestNode {
  return { id, position: { x, y }, data: { title: id } }
}

describe('node position history', () => {
  it('records and reapplies only changed node positions', () => {
    const first = createNode('first', 10, 20)
    const second = createNode('second', 30, 40)
    const movedFirst = { ...first, position: { x: 110, y: 220 } }
    const plan = createNodePositionHistoryPlan([first, second], [movedFirst, second])

    expect(plan).toEqual({
      kind: 'node-positions',
      before: { first: { x: 10, y: 20 } },
      after: { first: { x: 110, y: 220 } },
    })
    if (plan.kind !== 'node-positions') {
      throw new Error('Expected a node position history entry')
    }

    const restoredNodes = applyNodePositionHistory([movedFirst, second], plan.before)
    expect(restoredNodes).toEqual([first, second])
    expect(restoredNodes[1]).toBe(second)
    expect(applyNodePositionHistory([first, second], plan.after)).toEqual([movedFirst, second])
  })

  it('does not create history when positions are unchanged', () => {
    const node = createNode('node', 10, 20)

    expect(createNodePositionHistoryPlan([node], [node])).toEqual({ kind: 'unchanged' })
  })

  it('requires a full snapshot when drag changes node structure', () => {
    const node = createNode('node', 10, 20)
    const reparentedNode = { ...node, parentNode: 'group', position: { x: 30, y: 40 } }

    expect(createNodePositionHistoryPlan([node], [reparentedNode])).toEqual({ kind: 'snapshot-required' })
  })

  it('requires a full snapshot when nodes are added or removed', () => {
    const node = createNode('node', 10, 20)

    expect(createNodePositionHistoryPlan([node], [])).toEqual({ kind: 'snapshot-required' })
  })

  it('requires a full snapshot when node order changes', () => {
    const first = createNode('first', 10, 20)
    const second = createNode('second', 30, 40)

    expect(createNodePositionHistoryPlan([first, second], [second, first])).toEqual({ kind: 'snapshot-required' })
  })
})
