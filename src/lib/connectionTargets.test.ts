import { describe, expect, it, vi } from 'vitest'
import type { Node } from 'reactflow'
import { getConnectionTargetHandle, getNearbyConnectionTarget } from './connectionTargets'

const size = () => ({ width: 100, height: 80 })
function node(id: string, x = 0, y = 0, options: Partial<Node> = {}): Node {
  return { id, position: { x, y }, type: 'editableText', data: {}, ...options }
}
function target(nodes: Node[], point = { x: 50, y: 40 }, options: { zoom?: number; preferredNodeId?: string; sourceNodeId?: string } = {}) {
  return getNearbyConnectionTarget({ nodes, point, sourceNodeId: 'source', getSize: size, ...options })
}

describe('connection drop targets', () => {
  it('finds a moved group member using absolute geometry rather than stale positionAbsolute', () => {
    const nodes = [node('group', 900, 500, { type: 'groupFrame' }),
      node('child', 30, 120, { parentNode: 'group', positionAbsolute: { x: 0, y: 0 } })]
    expect(target(nodes, { x: 950, y: 650 })?.nodeId).toBe('child')
    expect(target(nodes, { x: 50, y: 150 })).toBeNull()
  })

  it('accumulates nested parent positions even when parent positionAbsolute is stale', () => {
    const nodes = [node('outer', 400, 500, { type: 'groupFrame' }),
      node('inner', 100, 200, { type: 'groupFrame', parentNode: 'outer', positionAbsolute: { x: 0, y: 0 } }),
      node('step', 30, 90, { type: 'diagramNode', parentNode: 'inner' })]
    expect(target(nodes, { x: 550, y: 820 })).toEqual({ nodeId: 'step', targetHandle: 'left-target', distance: 0 })
  })

  it.each([0.12, 1, 4, 10])('keeps the tolerance at 24 screen pixels (zoom %s)', zoom => {
    const nodes = [node('destination')]
    expect(target(nodes, { x: 100 + 23 / zoom, y: 40 }, { zoom })?.nodeId).toBe('destination')
    expect(target(nodes, { x: 100 + 25 / zoom, y: 40 }, { zoom })).toBeNull()
  })

  it('uses radial tolerance at a corner instead of a wider square', () => {
    expect(target([node('destination')], { x: 120, y: 100 })).toBeNull()
    expect(target([node('destination')], { x: 112, y: 96 })?.distance).toBe(20)
  })

  it.each([0, -1, Number.NaN, Infinity])('uses a safe zoom fallback for %s', zoom => {
    expect(target([node('destination')], { x: 123, y: 40 }, { zoom })?.nodeId).toBe('destination')
    expect(target([node('destination')], { x: 125, y: 40 }, { zoom })).toBeNull()
  })

  it('excludes the source, groups, invisible nodes and nonconnectable nodes', () => {
    expect(target([node('source'), node('frame', 0, 0, { type: 'groupFrame' }),
      node('native-frame', 0, 0, { type: 'group' }), node('hidden', 0, 0, { hidden: true }),
      node('disabled', 0, 0, { connectable: false })])).toBeNull()
  })

  it.each([{ hidden: true }, { data: { collapsed: true } }])('excludes descendants of an invisible ancestor %j', ancestorOptions => {
    const nodes = [node('outer', 0, 0, { type: 'groupFrame', ...ancestorOptions }),
      node('inner', 0, 0, { type: 'groupFrame', parentNode: 'outer' }), node('child', 0, 0, { parentNode: 'inner' })]
    expect(target(nodes)).toBeNull()
  })

  it('allows children of a visible nonconnectable group', () => {
    expect(target([node('frame', 0, 0, { type: 'groupFrame', connectable: false }),
      node('child', 0, 0, { parentNode: 'frame' })])?.nodeId).toBe('child')
  })

  it('rejects malformed cyclic or incomplete hierarchies without hanging', () => {
    expect(target([node('first', 0, 0, { parentNode: 'second' }),
      node('second', 0, 0, { parentNode: 'first' }), node('orphan', 0, 0, { parentNode: 'missing' })])).toBeNull()
  })

  it('uses measured dimensions first, then valid numeric styles, then size fallback', () => {
    const fallback = vi.fn(size)
    const resolve = (destination: Node, x: number) => getNearbyConnectionTarget({
      nodes: [destination], point: { x, y: 40 }, sourceNodeId: 'source', getSize: fallback,
    })
    expect(resolve(node('measured', 0, 0, { width: 300, height: 80, style: { width: 100, height: 80 } }), 290)?.nodeId).toBe('measured')
    expect(fallback).not.toHaveBeenCalled()
    expect(resolve(node('style', 0, 0, { width: 0, height: Number.NaN, style: { width: 250, height: 80 } }), 240)?.nodeId).toBe('style')
    expect(fallback).not.toHaveBeenCalled()
    expect(resolve(node('fallback', 0, 0, { style: { width: '100%', height: -5 } }), 90)?.nodeId).toBe('fallback')
    expect(fallback).toHaveBeenCalledOnce()
  })

  it('honors the actually hit node only when it remains an eligible nearby candidate', () => {
    const nodes = [node('front'), node('back', 0, 0, { zIndex: -10 }), node('far', 1000)]
    expect(target(nodes, undefined, { preferredNodeId: 'back' })?.nodeId).toBe('back')
    expect(target(nodes, undefined, { preferredNodeId: 'far' })?.nodeId).toBe('front')
    expect(target([...nodes, node('disabled', 0, 0, { connectable: false })], undefined, { preferredNodeId: 'disabled' })?.nodeId).toBe('front')
  })

  it('chooses the nearest candidate before stacking order and resolves overlaps like painted nodes', () => {
    expect(target([node('near'), node('farther-high', 110, 0, { zIndex: 5000 })])?.nodeId).toBe('near')
    expect(target([node('high', 0, 0, { zIndex: 20 }), node('low')])?.nodeId).toBe('high')
    expect(target([node('selected', 0, 0, { selected: true }), node('ordinary')])?.nodeId).toBe('selected')
    expect(target([node('earlier'), node('later')])?.nodeId).toBe('later')
  })

  it('accounts for ancestor stacking when visible children overlap another node', () => {
    expect(target([node('frame', 0, 0, { type: 'groupFrame', zIndex: 100 }),
      node('child', 0, 0, { parentNode: 'frame' }), node('other', 0, 0, { zIndex: 50 })])?.nodeId).toBe('child')
  })

  it('ignores invalid coordinates or unusable dimensions', () => {
    expect(target([node('candidate')], { x: Number.NaN, y: 0 })).toBeNull()
    expect(target([node('candidate', Infinity)])).toBeNull()
    expect(getNearbyConnectionTarget({ nodes: [node('candidate')], point: { x: 0, y: 0 }, sourceNodeId: 'source',
      getSize: () => ({ width: 0, height: Number.NaN }) })).toBeNull()
  })
})

describe('actual target handles', () => {
  const bounds = { x: 100, y: 200, width: 190, height: 118 }
  it.each([
    ['left-target', { x: 100, y: 259 }], ['right-target', { x: 290, y: 259 }],
    ['top-target', { x: 195, y: 200 }], ['bottom-target', { x: 195, y: 318 }],
  ])('finds the actual ordinary %s port', (handle, point) => {
    expect(getConnectionTargetHandle(node('text'), point as { x: number; y: number }, bounds)).toBe(handle)
  })

  it('preserves a valid preferred target and converts a valid preferred source side', () => {
    expect(getConnectionTargetHandle(node('text'), { x: 100, y: 259 }, bounds, 'right-source')).toBe('right-target')
    expect(getConnectionTargetHandle(node('text'), { x: 100, y: 259 }, bounds, 'bottom-target')).toBe('bottom-target')
  })

  it('never returns diagram right/bottom targets that do not exist', () => {
    const diagram = node('step', 0, 0, { type: 'diagramNode' })
    expect(getConnectionTargetHandle(diagram, { x: 290, y: 259 }, bounds, 'right-source')).toBe('top-target')
    expect(getConnectionTargetHandle(diagram, { x: 100, y: 318 }, bounds, 'bottom-source')).toBe('left-target')
    expect(getConnectionTargetHandle(diagram, { x: 290, y: 259 }, bounds, 'left-source')).toBe('left-target')
  })

  it.each(['audioProduction', 'videoGeneration'])('uses only the rendered left target for %s', type => {
    expect(getConnectionTargetHandle(node('production', 0, 0, { type }), { x: 290, y: 259 }, bounds, 'right-source')).toBe('left-target')
  })
})
