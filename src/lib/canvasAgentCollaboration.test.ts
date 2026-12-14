import { describe, expect, it, vi } from 'vitest'
import type { Node } from 'reactflow'
import type { StoredNodeData } from './flowStorage'
import { canvasCollaborationSignature, planCanvasChanges, readCanvasContext, type CanvasAgentState, type CanvasChanges } from './canvasAgent'
import { executeCanvasAgentCommand, liveCanvasAgentOptions, type CanvasAgentOptions } from '../hooks/useCanvasAgent'

function fixture(): CanvasAgentState {
  return { projectId: 'p', boardId: 'b', title: '板', version: 'v1', readOnly: false, selectedNodeIds: [], nodes: [
    { id: 'group', type: 'groupFrame', position: { x: 100, y: 200 }, data: { title: '角色' } },
    { id: 'nested', type: 'groupFrame', parentNode: 'group', position: { x: 20, y: 30 }, data: { title: '造型' } },
    { id: 'a', type: 'editableText', parentNode: 'nested', position: { x: 10, y: 15 }, data: { title: '人工参考', contentHtml: '<p>保留</p>' } },
    { id: 'b', type: 'editableText', parentNode: 'group', position: { x: 50, y: 60 }, data: { title: '步骤', contentHtml: '' } },
    { id: 'outside', type: 'editableText', position: { x: 700, y: 500 }, data: { title: '外部', contentHtml: '' } },
    { id: 'other', type: 'groupFrame', position: { x: 900, y: 700 }, data: { title: '场景' } },
  ], edges: [{ id: 'inside-edge', source: 'a', target: 'b' }, { id: 'cross-edge', source: 'b', target: 'outside' }] }
}
const prepareMedia = vi.fn()
const options = () => ({ prepareMedia, createId: () => crypto.randomUUID() })
function world(nodes: Array<Node<StoredNodeData>>, id: string) {
  const byId = new Map(nodes.map(node => [node.id, node])); const node = byId.get(id)!
  let x = node.position.x; let y = node.position.y; let parent = node.parentNode
  while (parent) { const p = byId.get(parent)!; x += p.position.x; y += p.position.y; parent = p.parentNode }
  return { x, y }
}
async function rejectUnchanged(state: CanvasAgentState, changes: Omit<CanvasChanges, 'expectedVersion'>, message: string) {
  const original = JSON.stringify(state); const media = vi.fn()
  const pending = planCanvasChanges(state, { expectedVersion: 'v1', ...changes }, { ...options(), prepareMedia: media })
  if (message) await expect(pending).rejects.toThrow(message)
  else await expect(pending).rejects.toThrow()
  expect(JSON.stringify(state)).toBe(original); expect(media).not.toHaveBeenCalled()
}

describe('AI组协作范围与整理', () => {
  it('移出嵌套组保留世界位置、旧内容与其余节点，输出受影响组', async () => {
    const state = fixture(); const original = JSON.stringify(state)
    const plan = await planCanvasChanges(state, { expectedVersion: 'v1', move: [{ id: 'a', parentId: null }] }, options())
    expect(plan.nodes.find(node => node.id === 'a')).toMatchObject({ position: { x: 130, y: 245 }, data: { contentHtml: '<p>保留</p>' } })
    expect(plan.nodes.find(node => node.id === 'a')?.parentNode).toBeUndefined()
    expect(plan.updatedIds).toEqual(['a']); expect(plan.movedIds).toEqual(['a'])
    expect(plan.affectedGroupIds.sort()).toEqual(['group', 'nested'])
    expect(plan.nodes.find(node => node.id === 'other')).toEqual({ ...state.nodes.find(node => node.id === 'other'), selected: false })
    expect(JSON.stringify(state)).toBe(original)
  })
  it('移入组默认保留世界位置，显式position为目标组内坐标', async () => {
    const state = fixture()
    const keep = await planCanvasChanges(state, { expectedVersion: 'v1', move: [{ id: 'outside', parentId: 'nested' }] }, options())
    expect(world(keep.nodes, 'outside')).toEqual({ x: 700, y: 500 })
    expect(keep.nodes.find(node => node.id === 'outside')?.position).toEqual({ x: 580, y: 270 })
    const explicit = await planCanvasChanges(state, { expectedVersion: 'v1', move: [{ id: 'outside', parentId: 'nested', position: { x: 40, y: 50 } }] }, options())
    expect(world(explicit.nodes, 'outside')).toEqual({ x: 160, y: 280 })
  })
  it('同批父子移动按新层级解析，保留移动子节点的原世界位置', async () => {
    const moves = [{ id: 'a', parentId: 'nested' }, { id: 'nested', parentId: 'other', position: { x: 20, y: 40 } }]
    for (const batch of [moves, [...moves].reverse()]) {
      const plan = await planCanvasChanges(fixture(), { expectedVersion: 'v1', move: batch }, options())
      expect(world(plan.nodes, 'nested')).toEqual({ x: 920, y: 740 })
      expect(world(plan.nodes, 'a')).toEqual({ x: 130, y: 245 })
      expect(plan.nodes.findIndex(node => node.id === 'other')).toBeLessThan(plan.nodes.findIndex(node => node.id === 'nested'))
    }
  })
  it('同批更新目标父组位置后移入节点仍保留节点原世界位置', async () => {
    const plan = await planCanvasChanges(fixture(), { expectedVersion: 'v1', update: [{ id: 'other', position: { x: 1200, y: 1500 } }], move: [{ id: 'a', parentId: 'other' }] }, options())
    expect(world(plan.nodes, 'a')).toEqual({ x: 130, y: 245 })
  })
  it('限定组允许嵌套内容与内部归属调整，读取仍可查看外部但说明不可编辑', async () => {
    const state = { ...fixture(), collaboration: { groupId: 'group' } }
    const plan = await planCanvasChanges(state, { expectedVersion: 'v1', move: [{ id: 'a', parentId: 'group' }], update: [{ id: 'b', text: '新步骤' }] }, options())
    expect(world(plan.nodes, 'a')).toEqual({ x: 130, y: 245 })
    expect(plan.fittableGroupIds.sort()).toEqual(['group', 'nested'])
    const context = readCanvasContext(state)
    expect(context.collaboration).toEqual({ groupId: 'group', protectedGroupIds: [] })
    expect(context.nodes.find(node => node.id === 'a')?.editableByAI).toBe(true)
    expect(context.nodes.find(node => node.id === 'outside')?.editableByAI).toBe(false)
  })
  it('限定组的混合批次越界时整批拒绝，不预解码媒体', async () => {
    await rejectUnchanged({ ...fixture(), collaboration: { groupId: 'group' } }, {
      update: [{ id: 'b', title: '合法部分' }, { id: 'outside', title: '越界部分' }], insert: [{ type: 'image', parentId: 'group' }],
    }, '超出本次协作组范围')
  })
  it('限定组的新内容必须显式放入授权组内', async () => {
    const state = { ...fixture(), collaboration: { groupId: 'group' } }
    await rejectUnchanged(state, { insert: [{ id: 'new', type: 'text' }] }, '超出本次协作组范围')
    const plan = await planCanvasChanges(state, { expectedVersion: 'v1', insert: [{ id: 'sub', type: 'group', parentId: 'group' }, { id: 'new', type: 'text', parentId: 'sub' }] }, options())
    expect(plan.createdIds).toEqual(['sub', 'new'])
  })
  it.each([
    { move: [{ id: 'outside', parentId: 'group' }] },
    { move: [{ id: 'b', parentId: null }] },
    { move: [{ id: 'b', parentId: 'other' }] },
  ])('限定组禁止从外部移入或向外移出 %j', async changes => {
    await rejectUnchanged({ ...fixture(), collaboration: { groupId: 'group' } }, changes, '超出本次协作组范围')
  })
  it('协作根组归属不能被AI调整，避免改变授权边界', async () => {
    await rejectUnchanged({ ...fixture(), collaboration: { groupId: 'group' } }, { move: [{ id: 'group', parentId: null }] }, '协作根组')
  })
  it.each([
    { update: [{ id: 'a', text: '覆盖参考' }] },
    { move: [{ id: 'a', parentId: null }] },
    { move: [{ id: 'outside', parentId: 'nested' }] },
    { insert: [{ type: 'text' as const, parentId: 'nested' }] },
    { removeEdgeIds: ['inside-edge'] },
    { edges: [{ id: 'inside-edge', source: 'outside', target: 'b' }] },
  ])('保护组继承到成员和关联连线，不能绕过 %j', async changes => {
    await rejectUnchanged({ ...fixture(), collaboration: { protectedGroupIds: ['nested'] } }, changes, '保护')
  })
  it('持久化aiProtected在调用方未传策略时仍生效；模型伪造策略不能解锁', async () => {
    const state = fixture(); state.nodes[1].data = { ...state.nodes[1].data, aiProtected: true }
    await rejectUnchanged(state, { update: [{ id: 'a', title: '试图改写' }], collaboration: { protectedGroupIds: [] } } as Omit<CanvasChanges, 'expectedVersion'>, '保护')
    expect(readCanvasContext(state).collaboration.protectedGroupIds).toEqual(['nested'])
  })
  it('包含保护组的祖先不能移动或重分组，可改自身标题，fit不能间接移动保护内容', async () => {
    const state = { ...fixture(), collaboration: { protectedGroupIds: ['nested'] } }
    await rejectUnchanged(state, { update: [{ id: 'group', position: { x: 1000, y: 1000 } }] }, '保护')
    await rejectUnchanged(state, { move: [{ id: 'group', parentId: 'other' }] }, '保护')
    const plan = await planCanvasChanges(state, { expectedVersion: 'v1', update: [{ id: 'group', title: '整理角色组' }, { id: 'b', title: '新步骤' }] }, options())
    expect(plan.fittableGroupIds).toEqual(['other'])
    expect(plan.affectedGroupIds).toEqual([])
    expect(world(plan.nodes, 'a')).toEqual(world(state.nodes, 'a'))
  })
  it('限定组连线删除只允许两个端点都在范围内；跨界旧连线不能重接以绕过', async () => {
    const state = { ...fixture(), collaboration: { groupId: 'group' } }
    const plan = await planCanvasChanges(state, { expectedVersion: 'v1', removeEdgeIds: ['inside-edge'] }, options())
    expect(plan.edges.map(edge => edge.id)).toEqual(['cross-edge']); expect(plan.removedEdgeIds).toEqual(['inside-edge'])
    await rejectUnchanged(state, { removeEdgeIds: ['cross-edge'] }, '超出')
    await rejectUnchanged(state, { edges: [{ id: 'cross-edge', source: 'a', target: 'b' }] }, '超出')
    await rejectUnchanged(state, { edges: [{ source: 'a', target: 'outside' }] }, '超出')
  })
  it.each([
    { move: [{ id: 'group', parentId: 'nested' }] },
    { move: [{ id: 'a', parentId: 'outside' }] },
    { move: [{ id: 'a', parentId: 'group' }, { id: 'a', parentId: null }] },
    { removeEdgeIds: ['missing'] },
    { removeEdgeIds: ['inside-edge', 'inside-edge'] },
    { removeEdgeIds: ['inside-edge'], edges: [{ id: 'inside-edge', source: 'a', target: 'b' }] },
    { move: [{ id: 'a', parentId: null }], update: [{ id: 'a', position: { x: 10, y: 20 } }] },
  ])('无效整理事务不会部分修改 %j', async changes => {
    await rejectUnchanged(fixture(), changes, '')
  })
  it('协作组已删除时写入失败关闭；策略签名忽略顺序与重复项', async () => {
    const state = fixture()
    await rejectUnchanged({ ...state, collaboration: { groupId: 'deleted' } }, { update: [{ id: 'a', title: 'x' }] }, '协作组已不存在')
    expect(canvasCollaborationSignature({ ...state, collaboration: { protectedGroupIds: ['nested','group','nested'] } }))
      .toBe(canvasCollaborationSignature({ ...state, collaboration: { protectedGroupIds: ['group','nested'] } }))
  })
})

describe('异步AI执行期间的人类协作范围变更', () => {
  it.each(['scope','protection'])('恢复点等待期间用户更改%s后拒绝旧计划', async kind => {
    let state = fixture(); let release: (() => void) | undefined
    const apply = vi.fn(); const beforeApply = vi.fn(() => new Promise<void>(resolve => { release = resolve }))
    const options: CanvasAgentOptions = { projectId: 'p', boardId: 'b', sessionId: 'session', readOnly: false, getState: () => state,
      apply, beforeApply, save: vi.fn(), onActivity: vi.fn() }
    const pending = executeCanvasAgentCommand({ id: 'req', projectId: 'p', boardId: 'b', sessionId: 'session', deadline: Date.now() + 10000,
      method: 'apply', params: { expectedVersion: 'v1', update: [{ id: 'a', text: 'AI更新' }] } }, options, () => true)
    await vi.waitFor(() => expect(beforeApply).toHaveBeenCalled())
    state = { ...state, collaboration: kind === 'scope' ? { groupId: 'other' } : { protectedGroupIds: ['nested'] } }
    release!()
    await expect(pending).rejects.toThrow('协作范围或参考组保护已变化'); expect(apply).not.toHaveBeenCalled()
  })
})


describe('长轮询执行使用最新render而非收到命令时的闭包', () => {
  it.each(['scope','protection','readOnly','readOnlyOption','session'])('解码期间整份render options替换为%s后拒绝旧计划', async kind => {
    const initialState = fixture(); let release: ((media: { type: 'imageNode'; width: number; height: number; data: StoredNodeData }) => void) | undefined
    const oldApply = vi.fn(); const newApply = vi.fn(); const prepareMedia = vi.fn(() => new Promise<{ type: 'imageNode'; width: number; height: number; data: StoredNodeData }>(resolve => { release = resolve }))
    const first: CanvasAgentOptions = { projectId: 'p', boardId: 'b', sessionId: 'session', readOnly: false, getState: () => initialState,
      apply: oldApply, beforeApply: vi.fn(), save: vi.fn(), onActivity: vi.fn() }
    let current = first
    const pending = executeCanvasAgentCommand({ id: 'req', projectId: 'p', boardId: 'b', sessionId: 'session', deadline: Date.now() + 10000,
      method: 'apply', params: { expectedVersion: 'v1', insert: [{ id: 'new-image', type: 'image', parentId: 'nested' }] } }, liveCanvasAgentOptions(() => current), () => true, { prepareMedia, readImage: vi.fn() })
    await vi.waitFor(() => expect(prepareMedia).toHaveBeenCalled())
    const nextState = { ...initialState, ...(kind === 'readOnly' ? { readOnly: true } : {}),
      ...(kind === 'scope' ? { collaboration: { groupId: 'other' } } : kind === 'protection' ? { collaboration: { protectedGroupIds: ['nested'] } } : {}) }
    current = { ...first, apply: newApply, getState: () => nextState, ...(kind === 'session' ? { sessionId: 'new-session' } : {}), ...(kind === 'readOnlyOption' ? { readOnly: true } : {}) }
    release!({ type: 'imageNode', width: 10, height: 10, data: { title: '', assetId: 'img', naturalWidth: 10, naturalHeight: 10, overlayStrokes: [] } })
    await expect(pending).rejects.toThrow()
    expect(oldApply).not.toHaveBeenCalled(); expect(newApply).not.toHaveBeenCalled(); expect(first.beforeApply).not.toHaveBeenCalled()
  })
  it('解码等待后同会话新render的恢复点回调会被调用', async () => {
    const state = fixture(); let release: ((media: { type: 'imageNode'; width: number; height: number; data: StoredNodeData }) => void) | undefined
    const firstBefore = vi.fn(); const latestBefore = vi.fn(); const apply = vi.fn()
    const first: CanvasAgentOptions = { projectId: 'p', boardId: 'b', sessionId: 'session', readOnly: false, getState: () => state,
      apply, beforeApply: firstBefore, save: vi.fn(), onActivity: vi.fn() }
    let current = first
    const prepareMedia = vi.fn(() => new Promise<{ type: 'imageNode'; width: number; height: number; data: StoredNodeData }>(resolve => { release = resolve }))
    const pending = executeCanvasAgentCommand({ id: 'req', projectId: 'p', boardId: 'b', sessionId: 'session', deadline: Date.now() + 10000,
      method: 'apply', params: { expectedVersion: 'v1', insert: [{ id: 'image', type: 'image' }] } }, liveCanvasAgentOptions(() => current), () => true, { prepareMedia, readImage: vi.fn() })
    await vi.waitFor(() => expect(prepareMedia).toHaveBeenCalled())
    current = { ...first, beforeApply: latestBefore }
    release!({ type: 'imageNode', width: 10, height: 10, data: { title: '', assetId: 'img', naturalWidth: 10, naturalHeight: 10, overlayStrokes: [] } })
    await pending
    expect(firstBefore).not.toHaveBeenCalled(); expect(latestBefore).toHaveBeenCalledOnce(); expect(apply).toHaveBeenCalledOnce()
  })
  it('恢复点等待期间同会话重新渲染后使用最新apply回调', async () => {
    const state = fixture(); let release: (() => void) | undefined
    const firstApply = vi.fn(); const latestApply = vi.fn(); const latestActivity = vi.fn()
    const beforeApply = vi.fn(() => new Promise<void>(resolve => { release = resolve }))
    const first: CanvasAgentOptions = { projectId: 'p', boardId: 'b', sessionId: 'session', readOnly: false, getState: () => state,
      apply: firstApply, beforeApply, save: vi.fn(), onActivity: vi.fn() }
    let current = first
    const pending = executeCanvasAgentCommand({ id: 'req', projectId: 'p', boardId: 'b', sessionId: 'session', deadline: Date.now() + 10000,
      method: 'apply', params: { expectedVersion: 'v1', update: [{ id: 'b', text: '最新回调' }] } }, liveCanvasAgentOptions(() => current), () => true)
    await vi.waitFor(() => expect(beforeApply).toHaveBeenCalled())
    current = { ...first, apply: latestApply, onActivity: latestActivity }
    release!(); await pending
    expect(firstApply).not.toHaveBeenCalled(); expect(latestApply).toHaveBeenCalledOnce(); expect(latestActivity).toHaveBeenCalledOnce()
  })
})
