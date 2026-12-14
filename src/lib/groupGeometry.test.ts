import { describe, expect, it } from 'vitest'
import type { Node } from 'reactflow'
import { fitGroupsAroundChildren } from './groupGeometry'

type TestData = {
  title?: string
  collapsed?: boolean
  expandedWidth?: number
  expandedHeight?: number
  naturalWidth?: number
  naturalHeight?: number
}
type TestNode = Node<TestData>

function group(id = 'group', parentNode?: string): TestNode {
  return {
    id, type: 'groupFrame', position: { x: 100, y: 100 }, parentNode,
    width: 1200, height: 1000, style: { width: 1200, height: 1000, opacity: 0.8 },
    data: { title: id, expandedWidth: 1200, expandedHeight: 1000 },
  }
}

function item(id: string, parentNode: string, x: number, y: number, width = 100, height = 80): TestNode {
  return { id, type: 'imageNode', parentNode, position: { x, y }, style: { width, height }, data: {} }
}

const getNodeSize = (node: TestNode) => ({
  width: typeof node.style?.width === 'number' ? node.style.width : node.width ?? 100,
  height: typeof node.style?.height === 'number' ? node.style.height : node.height ?? 80,
})

function fit(nodes: TestNode[], ids: Iterable<string> = ['group']) {
  return fitGroupsAroundChildren(nodes, ids, { getNodeSize })
}

function find(nodes: TestNode[], id: string) {
  return nodes.find((node) => node.id === id)!
}

function absolute(nodes: TestNode[], id: string) {
  const node = find(nodes, id)
  const result = { ...node.position }
  let parent = node.parentNode ? find(nodes, node.parentNode) : undefined
  while (parent) {
    result.x += parent.position.x
    result.y += parent.position.y
    parent = parent.parentNode ? find(nodes, parent.parentNode) : undefined
  }
  return result
}

describe('group geometry after completed content edits', () => {
  it('does not traverse the board when the requested group iterator is empty', () => {
    let reads = 0
    const node = group()
    Object.defineProperty(node, 'id', { get: () => { reads += 1; return 'group' } })
    const nodes = [node]
    const empty = new Set<string>().values()
    expect(fit(nodes, empty)).toBe(nodes)
    expect(reads).toBe(0)
  })

  it('fits targets supplied by a single-use iterator', () => {
    const nodes = [group(), item('child', 'group', 28, 108)]
    expect(fit(nodes, new Set(['group']).values())).toEqual(fit(nodes, ['group']))
  })

  it('shrinks again when the rightmost and bottommost image moves inward', () => {
    const initial = [group(), item('a', 'group', 28, 108), item('b', 'group', 700, 600)]
    const expanded = fit(initial)
    expect(getNodeSize(find(expanded, 'group'))).toEqual({ width: 828, height: 708 })
    const moved = expanded.map((node) => node.id === 'b' ? { ...node, position: { x: 200, y: 150 } } : node)
    const compact = fit(moved)
    expect(getNodeSize(find(compact, 'group'))).toEqual({ width: 328, height: 258 })
    expect(find(compact, 'group')).toMatchObject({
      width: 328, height: 258, data: { expandedWidth: 328, expandedHeight: 258 },
    })
    expect(absolute(compact, 'a')).toEqual(absolute(moved, 'a'))
    expect(absolute(compact, 'b')).toEqual(absolute(moved, 'b'))
  })

  it('uses the supplied actual image size instead of natural image dimensions', () => {
    const image = item('image', 'group', 28, 108, 300, 160)
    image.data = { naturalWidth: 4000, naturalHeight: 2000 }
    const nodes = fit([group(), image])
    expect(getNodeSize(find(nodes, 'group'))).toEqual({ width: 356, height: 296 })
  })

  it('fits automatically collected ancestors using the newly fitted inner size', () => {
    const outer = group('outer')
    outer.position = { x: 100, y: 200 }
    const inner = group('inner', 'outer')
    inner.position = { x: 300, y: 250 }
    const leaf = item('leaf', 'inner', 100, 150, 80, 50)
    const initial = [outer, inner, leaf]
    const nodes = fit(initial, ['inner'])
    expect(find(nodes, 'inner')).toMatchObject({ width: 220, height: 186 })
    expect(find(nodes, 'outer')).toMatchObject({
      width: 276, height: 322,
      style: { width: 276, height: 322 },
    })
    expect(absolute(nodes, 'leaf')).toEqual({ x: 500, y: 600 })
    expect(absolute(nodes, 'leaf')).toEqual(absolute(initial, 'leaf'))
    expect(fit(nodes, ['inner'])).toBe(nodes)
  })

  it('keeps grandchildren fixed when only their outer frame is fitted', () => {
    const outer = group('outer')
    const inner = group('inner', 'outer')
    const leaf = item('leaf', 'inner', 70, 120)
    const initial = [outer, inner, leaf]
    const nodes = fit(initial, ['outer'])
    expect(absolute(nodes, 'inner')).toEqual(absolute(initial, 'inner'))
    expect(absolute(nodes, 'leaf')).toEqual(absolute(initial, 'leaf'))
    expect(find(nodes, 'leaf').position).toEqual(leaf.position)
  })

  it('shrinks an empty expanded frame to the minimum without moving its origin', () => {
    const initial = group()
    const nodes = fit([initial])
    expect(find(nodes, 'group')).toMatchObject({
      position: initial.position, width: 220, height: 180,
      data: { expandedWidth: 220, expandedHeight: 180 },
    })
  })

  it('shrinks after the extremal child is deleted or detached', () => {
    const initial = [group(), item('a', 'group', 28, 108, 50, 20), item('b', 'group', 900, 800)]
    const removed = fit(initial.filter((node) => node.id !== 'b'))
    const detached = fit(initial.map((node) => node.id === 'b' ? { ...node, parentNode: undefined } : node))
    expect(getNodeSize(find(removed, 'group'))).toEqual({ width: 220, height: 180 })
    expect(getNodeSize(find(detached, 'group'))).toEqual({ width: 220, height: 180 })
    expect(find(detached, 'b')).toEqual({ ...initial[2], parentNode: undefined })
  })

  it('keeps a collapsed card and its content fixed while updating expansion dimensions', () => {
    const collapsed = group()
    collapsed.data.collapsed = true
    collapsed.width = 240
    collapsed.height = 100
    collapsed.style = { ...collapsed.style, width: 240, height: 100 }
    const initial = [collapsed, item('child', 'group', 200, 250, 300, 160)]
    const nodes = fit(initial)
    expect(find(nodes, 'group')).toMatchObject({
      position: collapsed.position, width: 240, height: 100, style: collapsed.style,
      data: { collapsed: true, expandedWidth: 356, expandedHeight: 296 },
    })
    expect(find(nodes, 'child')).toEqual(initial[1])
    expect(absolute(nodes, 'child')).toEqual(absolute(initial, 'child'))
    expect(find(nodes, 'group').position).toBe(collapsed.position)
    expect(find(nodes, 'group').style).toBe(collapsed.style)
    expect(fit(nodes)).toBe(nodes)
  })

  it('uses the collapsed card visible size when fitting its parent', () => {
    const outer = group('outer')
    const collapsed = group('collapsed', 'outer')
    collapsed.data.collapsed = true
    collapsed.width = 240
    collapsed.height = 100
    collapsed.style = { width: 240, height: 100 }
    const initial = [outer, collapsed, item('hidden', 'collapsed', 400, 600, 800, 500)]
    const nodes = fit(initial, ['collapsed'])
    expect(find(nodes, 'outer')).toMatchObject({ width: 296, height: 236 })
    expect(find(nodes, 'collapsed').data.expandedWidth).toBe(856)
    expect(absolute(nodes, 'collapsed')).toEqual(absolute(initial, 'collapsed'))
    expect(absolute(nodes, 'hidden')).toEqual(absolute(initial, 'hidden'))
  })

  it('preserves input objects, unrelated nodes, data, and other style properties', () => {
    const unrelated = { ...item('outside', 'missing-parent', 10, 20), selected: true }
    const initial = [group(), item('child', 'group', 50, 200), unrelated]
    const before = structuredClone(initial)
    for (const node of initial) {
      Object.freeze(node.data)
      Object.freeze(node.position)
      Object.freeze(node.style)
      Object.freeze(node)
    }
    const nodes = fit(initial, ['group', 'group', 'missing'])
    expect(initial).toEqual(before)
    expect(find(nodes, 'outside')).toBe(unrelated)
    expect(find(nodes, 'group').data.title).toBe('group')
    expect(find(nodes, 'group').style?.opacity).toBe(0.8)
  })

  it('fits only authorized groups without rebasing an external ancestor or protected subtree', () => {
    const initial = [group('outer'), group('allowed', 'outer'), item('child', 'allowed', 200, 300),
      group('reference', 'outer'), item('reference-child', 'reference', 40, 150)]
    const before = structuredClone(initial)
    const nodes = fitGroupsAroundChildren(initial, ['allowed'], {
      getNodeSize, canFitGroup: node => node.id === 'allowed',
    })
    expect(find(nodes, 'outer')).toBe(initial[0])
    expect(find(nodes, 'reference')).toBe(initial[3])
    expect(find(nodes, 'reference-child')).toBe(initial[4])
    expect(find(nodes, 'allowed')).not.toBe(initial[1])
    expect(absolute(nodes, 'child')).toEqual(absolute(initial, 'child'))
    expect(initial).toEqual(before)
  })

  it('leaves all geometry intact when no requested group is authorized', () => {
    const initial = [group('outer'), group('reference', 'outer'), item('child', 'reference', 200, 300)]
    expect(fitGroupsAroundChildren(initial, ['reference'], {getNodeSize, canFitGroup: () => false})).toBe(initial)
  })

  it('accepts custom padding and minimum dimensions', () => {
    const nodes = fitGroupsAroundChildren([group(), item('child', 'group', 30, 40, 50, 20)], ['group'], {
      getNodeSize, paddingX: 10, paddingTop: 15, paddingBottom: 5, minWidth: 60, minHeight: 30,
    })
    expect(find(nodes, 'group')).toMatchObject({
      position: { x: 120, y: 125 }, width: 70, height: 40,
    })
    expect(absolute(nodes, 'child')).toEqual({ x: 130, y: 140 })
  })

  it('preserves references when geometry is unchanged or there are no target groups', () => {
    const initial = [group(), item('child', 'group', 28, 108)]
    const fitted = fit(initial)
    expect(find(fitted, 'child')).toBe(initial[1])
    expect(find(fitted, 'group').position).toBe(initial[0].position)
    expect(fit(fitted)).toBe(fitted)
    expect(fit(fitted, [])).toBe(fitted)
    expect(fit(fitted, ['missing'])).toBe(fitted)
  })
})
