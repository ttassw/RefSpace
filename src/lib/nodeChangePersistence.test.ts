import { describe, expect, it } from 'vitest'
import type { NodeChange } from 'reactflow'
import { hasPersistentEdgeMutation, hasPersistentNodeMutation } from './nodeChangePersistence'

describe('node change persistence classification', () => {
  it('does not treat select-only changes as persistent content mutations', () => {
    expect(hasPersistentNodeMutation([
      { id: 'node-a', type: 'select', selected: true },
      { id: 'node-b', type: 'select', selected: false },
    ])).toBe(false)
  })

  it('treats position and completed resize changes as persistent content mutations', () => {
    expect(hasPersistentNodeMutation([
      { id: 'node-a', type: 'position', position: { x: 12, y: 18 }, dragging: false },
    ])).toBe(true)
    expect(hasPersistentNodeMutation([
      { id: 'node-a', type: 'dimensions', dimensions: { width: 320, height: 180 }, resizing: false },
    ] as NodeChange[])).toBe(true)
    expect(hasPersistentNodeMutation([
      { id: 'node-a', type: 'dimensions', dimensions: { width: 321, height: 181 }, resizing: true },
    ] as NodeChange[])).toBe(false)
  })
})

describe('edge change persistence classification', () => {
  it('does not treat select-only changes as persistent content mutations', () => {
    expect(hasPersistentEdgeMutation([
      { id: 'edge-a', type: 'select', selected: true },
      { id: 'edge-b', type: 'select', selected: false },
    ])).toBe(false)
  })

  it('treats removal as a persistent content mutation', () => {
    expect(hasPersistentEdgeMutation([{ id: 'edge-a', type: 'remove' }])).toBe(true)
  })
})
