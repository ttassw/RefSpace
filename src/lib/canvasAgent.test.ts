import { describe, expect, it, vi } from 'vitest'
import { MarkerType } from 'reactflow'
import { planCanvasChanges, readCanvasContext, type CanvasAgentState, type PreparedCanvasMedia } from './canvasAgent'
import { executeCanvasAgentCommand, type CanvasAgentOptions } from '../hooks/useCanvasAgent'

function state(): CanvasAgentState {
  return { projectId: 'project', boardId: 'board', title: '参考板', version: 'v1', readOnly: false,
    selectedNodeIds: ['group'], nodes: [
      { id: 'group', type: 'groupFrame', position: { x: 0, y: 0 }, data: { title: '角色参考', collapsed: true } },
      { id: 'nested', type: 'groupFrame', parentNode: 'group', position: { x: 10, y: 10 }, data: { title: '服装' } },
      { id: 'image', type: 'imageNode', parentNode: 'nested', position: { x: 10, y: 10 }, data: { title: '参考图', assetId: 'img1', naturalWidth: 20, naturalHeight: 20, imageSrc: 'data:image/png;base64,secret', overlayStrokes: [] } },
      { id: 'text', type: 'editableText', parentNode: 'group', position: { x: 0, y: 0 }, data: { title: '说明', contentHtml: '<div>保留原链接 https://example.com/assets</div>' } },
      { id: 'diagram', type: 'diagramNode', parentNode: 'group', position: { x: 0, y: 0 }, data: { title: '审核', kind: 'decision', document: { blocks: [{ id: 'd', type: 'text', html: '<p>检查造型</p>' }, { id: 'i', type: 'image', assetId: 'doc-image', alt: '样板' }] } } },
    ], edges: [{ id: 'edge', source: 'text', target: 'diagram', label: '需要复审' }] }
}
const createId = () => crypto.randomUUID()
const media: PreparedCanvasMedia = { type: 'imageNode', width: 100, height: 100, data: { title: '', assetId: 'newimg', naturalWidth: 100, naturalHeight: 100, overlayStrokes: [] } }

describe('AI画布读取', () => {
  it('读取折叠及嵌套组、说明、图片ID、链接和方向连线，剔除内联媒体', () => {
    const result = readCanvasContext(state(), { scope: 'selection' })
    expect(result.total).toBe(5)
    expect(result.nodes.find(n => n.id === 'image')?.parentTitles).toEqual(['角色参考','服装'])
    expect(result.nodes.find(n => n.id === 'image')?.imageAssetIds).toEqual(['img1'])
    expect(JSON.stringify(result)).not.toContain('base64,secret')
    expect(result.nodes.find(n => n.id === 'text')?.links).toEqual(['https://example.com/assets'])
    expect(result.nodes.find(n => n.id === 'diagram')?.text).toBe('检查造型')
    expect(result.nodes.find(n => n.id === 'diagram')?.imageAssetIds).toEqual(['doc-image'])
    expect(result.edges[0]).toMatchObject({ source: 'text', target: 'diagram', label: '需要复审' })
  })
  it('分页不丢组成员；空选区不偷偷扩大到全白板', () => {
    expect(readCanvasContext(state(), { groupId: 'group', limit: 2 }).nextOffset).toBe(2)
    expect(readCanvasContext(state(), { groupId: 'group', offset: 4, limit: 2 }).nextOffset).toBeNull()
    expect(() => readCanvasContext({ ...state(), selectedNodeIds: [] }, { scope: 'selection' })).toThrow('没有选中')
    expect(() => readCanvasContext(state(), { groupId: 'image' })).toThrow('参考组不存在')
  })
})

describe('AI画布变更', () => {
  it('一批创建原生流程图，父节点排序在前且保留旧内容', async () => {
    const before = state(); const original = JSON.stringify(before)
    const result = await planCanvasChanges(before, { expectedVersion: 'v1', insert: [
      { id: 'step', type: 'diagram', title: '检查', parentId: 'flow', kind: 'decision', text: '通过后继续' },
      { id: 'flow', type: 'group', title: '工作流', diagram: true },
    ], edges: [{ source: 'text', target: 'step', label: '进入' }] }, { prepareMedia: vi.fn(), createId })
    expect(result.nodes.findIndex(n => n.id === 'flow')).toBeLessThan(result.nodes.findIndex(n => n.id === 'step'))
    expect(result.edges.at(-1)).toMatchObject({ source: 'text', target: 'step', label: '进入' })
    expect(JSON.stringify(before)).toBe(original)
    expect(result.nodes.find(n => n.id === 'text')?.data).toEqual(before.nodes.find(n => n.id === 'text')?.data)
  })
  it('更新已有连线省略说明时保留人工标注及其他属性', async () => {
    const before = state(); before.edges[0] = { ...before.edges[0], type: 'smoothstep', style: { stroke: '#abc' },
      markerStart: 'custom-human-start', markerEnd: { type: MarkerType.Arrow, color: '#abc', width: 24 } }
    const original = JSON.stringify(before)
    const result = await planCanvasChanges(before, { expectedVersion: 'v1', edges: [
      { id: 'edge', source: 'diagram', target: 'text' },
    ] }, { prepareMedia: vi.fn(), createId })
    expect(result.edges[0]).toEqual({ ...before.edges[0], source: 'diagram', target: 'text' })
    expect(result.edges[0].label).toBe('需要复审')
    expect(JSON.stringify(before)).toBe(original)
  })
  it('新建流程图源连线显示方向箭头，普通源连线不增加标记，也不迁移既有无箭头连线', async () => {
    const before = state()
    before.edges.push({ id: 'existing-diagram', source: 'diagram', target: 'image', label: '人工未加箭头' })
    const original = JSON.stringify(before)
    const result = await planCanvasChanges(before, { expectedVersion: 'v1',
      insert: [{ id: 'new-step', type: 'diagram', title: '下一步' }], edges: [
        { id: 'workflow', source: 'diagram', target: 'text' },
        { id: 'new-workflow', source: 'new-step', target: 'diagram' },
        { id: 'reference', source: 'image', target: 'diagram' },
        { id: 'existing-diagram', source: 'diagram', target: 'image', label: '只改说明' },
      ],
    }, { prepareMedia: vi.fn(), createId })
    expect(result.edges.find(edge => edge.id === 'workflow')?.markerEnd).toMatchObject({ type: MarkerType.ArrowClosed })
    expect(result.edges.find(edge => edge.id === 'new-workflow')?.markerEnd).toMatchObject({ type: MarkerType.ArrowClosed })
    expect(result.edges.find(edge => edge.id === 'reference')?.markerEnd).toBeUndefined()
    expect(result.edges.find(edge => edge.id === 'existing-diagram')).toEqual({ ...before.edges[1], label: '只改说明' })
    expect(JSON.stringify(before)).toBe(original)
  })
  it('只有显式空字符串清除连线说明', async () => {
    const before = state()
    const result = await planCanvasChanges(before, { expectedVersion: 'v1', edges: [
      { id: 'edge', source: 'text', target: 'diagram', label: '' },
    ] }, { prepareMedia: vi.fn(), createId })
    expect(result.edges[0]).toEqual({ ...before.edges[0], label: '' })
    expect(before.edges[0].label).toBe('需要复审')
  })
  it('新连线省略说明时为空，500字说明仍可创建', async () => {
    const label = '标'.repeat(500)
    const result = await planCanvasChanges(state(), { expectedVersion: 'v1', edges: [
      { id: 'plain', source: 'image', target: 'text' },
      { id: 'annotated', source: 'image', target: 'diagram', label },
    ] }, { prepareMedia: vi.fn(), createId })
    expect(result.edges.find(edge => edge.id === 'plain')?.label).toBe('')
    expect(result.edges.find(edge => edge.id === 'annotated')?.label).toBe(label)
  })
  it.each([null, 42, false, {}, '标'.repeat(501)])('无效连线说明使整个批次失败且不污染原文档 %#', async invalid => {
    const before = state(); const original = JSON.stringify(before); const prepareMedia = vi.fn()
    await expect(planCanvasChanges(before, { expectedVersion: 'v1',
      insert: [{ type: 'image' }], update: [{ id: 'text', title: '不应生效' }], edges: [
        { id: 'edge', source: 'text', target: 'diagram', label: '不应生效' },
        { id: 'invalid', source: 'image', target: 'diagram', label: invalid as unknown as string },
      ],
    }, { prepareMedia, createId })).rejects.toThrow('连线说明无效或过长')
    expect(JSON.stringify(before)).toBe(original)
    expect(prepareMedia).not.toHaveBeenCalled()
  })
  it.each([
    { expectedVersion: 'old', insert: [{ type: 'text' as const }] },
    { expectedVersion: 'v1', insert: [{ id: 'text', type: 'image' as const }] },
    { expectedVersion: 'v1', insert: [{ type: 'text' as const, parentId: 'missing' }] },
    { expectedVersion: 'v1', insert: [{ id: 'a', type: 'group' as const, parentId: 'b' }, { id: 'b', type: 'group' as const, parentId: 'a' }] },
    { expectedVersion: 'v1', insert: [{ type: 'image' as const }], edges: [{ source: 'missing', target: 'text' }] },
  ])('无效批次不读取媒体、不修改文档 %j', async changes => {
    const before = state(); const original = JSON.stringify(before); const prepareMedia = vi.fn()
    await expect(planCanvasChanges(before, changes, { prepareMedia, createId })).rejects.toThrow()
    expect(prepareMedia).not.toHaveBeenCalled()
    expect(JSON.stringify(before)).toBe(original)
  })
  it('正文更新保留流程图图片；文字块与新正文保持一致', async () => {
    const result = await planCanvasChanges(state(), { expectedVersion: 'v1', update: [{ id: 'diagram', text: '新说明' }, { id: 'text', text: '新正文' }] }, { prepareMedia: vi.fn(), createId })
    expect(result.nodes.find(n => n.id === 'diagram')?.data).toMatchObject({ document: { blocks: [expect.objectContaining({ type: 'text' }), expect.objectContaining({ assetId: 'doc-image' })] } })
    expect(result.nodes.find(n => n.id === 'text')?.data).toMatchObject({ contentHtml: '<div>新正文</div>', promptBlocks: [expect.objectContaining({ contentHtml: '<div>新正文</div>' })] })
  })
  it.each(['full', 'half', 'third', 'quarter'] as const)('AI 更新正文保留人工图片宽度 %s', async widthPreset => {
    const before = state()
    const diagram = before.nodes.find(node => node.id === 'diagram')!
    if (!('document' in diagram.data) || !diagram.data.document) throw new Error('Missing diagram fixture')
    diagram.data.document = {
      blocks: diagram.data.document.blocks.map(block => block.type === 'image' ? { ...block, widthPreset } : block),
    }
    const originalImages = structuredClone(diagram.data.document.blocks.filter(block => block.type === 'image'))
    const read = readCanvasContext(before, { scope: 'board' })
    expect(read.nodes.find(node => node.id === 'diagram')?.data).toMatchObject({ document: { blocks: expect.arrayContaining(originalImages) } })
    const result = await planCanvasChanges(before, { expectedVersion: 'v1', update: [{ id: 'diagram', text: '更新说明并保留参考图排版' }] }, { prepareMedia: vi.fn(), createId })
    const updated = result.nodes.find(node => node.id === 'diagram')!
    expect(updated.data).toMatchObject({ document: { blocks: [expect.objectContaining({ type: 'text' }), ...originalImages] } })
    expect(diagram.data.document.blocks.filter(block => block.type === 'image')).toEqual(originalImages)
  })
  it('只读拒绝所有修改', async () => {
    await expect(planCanvasChanges({ ...state(), readOnly: true }, { expectedVersion: 'v1', insert: [{ type: 'text' }] }, { prepareMedia: vi.fn(), createId })).rejects.toThrow('只读')
  })
})

describe('异步操作身份与版本', () => {
  function setup() {
    let current = state(); let alive = true
    const options: CanvasAgentOptions = { projectId: 'project', boardId: 'board', sessionId: 'session', readOnly: false,
      getState: () => current, apply: vi.fn(), save: vi.fn(), onActivity: vi.fn() }
    const command = { id: 'request', projectId: 'project', boardId: 'board', sessionId: 'session', deadline: Date.now() + 60000,
      method: 'apply' as const, params: { expectedVersion: 'v1', insert: [{ type: 'image' }] } }
    return { options, command, isAlive: () => alive, change: (next: CanvasAgentState) => { current = next }, close: () => { alive = false } }
  }
  it.each(['version','project','closed','readonly'])('媒体加载期间%s变化时拒绝回写', async kind => {
    const t = setup(); let resolve!: (value: PreparedCanvasMedia) => void
    const pending = executeCanvasAgentCommand(t.command, t.options, t.isAlive, { prepareMedia: () => new Promise(r => { resolve = r }), readImage: vi.fn() })
    await Promise.resolve()
    if (kind === 'version') t.change({ ...state(), version: 'v2' })
    if (kind === 'project') t.change({ ...state(), projectId: 'other' })
    if (kind === 'closed') t.close()
    if (kind === 'readonly') t.change({ ...state(), readOnly: true })
    resolve(media)
    await expect(pending).rejects.toThrow()
    expect(t.options.apply).not.toHaveBeenCalled()
  })
  it('媒体失败不应用半批节点；过期命令在导入前拒绝', async () => {
    const t = setup()
    await expect(executeCanvasAgentCommand(t.command, t.options, t.isAlive, { prepareMedia: vi.fn().mockRejectedValue(new Error('坏文件')), readImage: vi.fn() })).rejects.toThrow('坏文件')
    expect(t.options.apply).not.toHaveBeenCalled()
    await expect(executeCanvasAgentCommand({ ...t.command, deadline: 0 }, t.options, t.isAlive)).rejects.toThrow('过期')
  })
  it('成功批次只应用一次；保存失败不会冒充成功', async () => {
    const t = setup()
    await executeCanvasAgentCommand(t.command, t.options, t.isAlive, { prepareMedia: vi.fn().mockResolvedValue(media), readImage: vi.fn() })
    expect(t.options.apply).toHaveBeenCalledTimes(1)
    vi.mocked(t.options.save).mockRejectedValue(new Error('磁盘失败'))
    await expect(executeCanvasAgentCommand({ ...t.command, method: 'save', params: { expectedVersion: 'v1' } }, t.options, t.isAlive)).rejects.toThrow('磁盘失败')
  })
})
