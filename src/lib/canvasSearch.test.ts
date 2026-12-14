import { describe, expect, it } from 'vitest'
import type { Node } from 'reactflow'
import { getDefaultFlowDocument, type StoredFlowProjectSnapshot, type StoredNodeData } from './flowStorage'
import { buildCanvasSearchIndex, searchCanvasIndex } from './canvasSearch'

function node(id: string, type: string, data: object, extra: Partial<Node<StoredNodeData>> = {}): Node<StoredNodeData> {
  return { id, type, position: { x: 0, y: 0 }, data: data as StoredNodeData, ...extra }
}
function project(...boards: { id: string; nodes: Node<StoredNodeData>[] }[]): StoredFlowProjectSnapshot {
  return { id: 'project', title: '开发项目', updatedAt: '', folders: [], boards: boards.map(({ id, nodes }) => ({
    document: { ...getDefaultFlowDocument(id), title: `白板 ${id}`, nodes },
    summary: { id, title: `白板 ${id}`, updatedAt: '', pinned: false, order: 0, nodeCount: nodes.length, edgeCount: 0, previewNodes: [] },
  })) }
}

it('finds rich text and hidden anchor destinations without indexing markup, script content or media bytes', () => {
  const value = project({ id: 'board', nodes: [node('text', 'editableText', { title: '制作计划', contentHtml: '<p>角色 <b>造型</b><br>审核</p><a href="https://sheet.example/assets?cat=plants&amp;page=2">资产表</a><script>secret-script</script><span data-internal="secret-attr">普通文本</span>',
    imageSrc: 'data:image/png;base64,base64-secret' })] })
  const index = buildCanvasSearchIndex(value)
  expect(searchCanvasIndex(index, '造型 审核')[0].snippet).toContain('角色 造型 审核')
  expect(searchCanvasIndex(index, 'sheet.example/assets')[0].matchedFields).toEqual(['link'])
  expect(searchCanvasIndex(index, 'cat=plants&page=2')).toHaveLength(1)
  for (const query of ['secret-script', 'secret-attr', 'base64-secret', '<b>']) expect(searchCanvasIndex(index, query)).toEqual([])
})

it('finds diagram text, document image descriptions and metadata for referenced assets only', () => {
  const value = project({ id: 'board', nodes: [node('diagram', 'diagramNode', { title: '检查', kind: 'decision', document: { blocks: [
    { id: 'text', type: 'text', html: '<p>物资运输</p><a href="https://workflow.example/gate">校验入口</a>' },
    { id: 'image', type: 'image', assetId: 'plant', alt: '地中海柏树' },
  ] } })] })
  const index = buildCanvasSearchIndex(value, [{ id: 'plant', fileName: 'cypress-final.png' }, { id: 'unrelated', name: '绝不相关' }])
  for (const query of ['物资运输', 'workflow.example', '地中海柏树', 'cypress-final.png']) expect(searchCanvasIndex(index, query)[0].nodeId).toBe('diagram')
  expect(searchCanvasIndex(index, '绝不相关')).toEqual([])
  expect(searchCanvasIndex(index, 'plant')).toEqual([])
})

it('includes legacy links, filenames and media descriptions but excludes opaque generated IDs', () => {
  const index = buildCanvasSearchIndex(project({ id: 'board', nodes: [
    node('legacy', 'editableText', { title: '原资料', contentHtml: '', links: [{ label: '旧图标表', url: 'https://example.com/icons' }] }),
    node('file', 'attachmentNode', { title: '数据文件', assetId: 'opaque-id', fileName: '物资清单.csv', relativePath: 'files/资源表.csv' }),
    node('audio', 'audioNode', { title: '参考录音', description: '雨夜森林', transcript: '需要快速撤离' }),
  ] }))
  expect(searchCanvasIndex(index, '旧图标表')[0].nodeId).toBe('legacy')
  expect(searchCanvasIndex(index, 'example.com/icons')[0].nodeId).toBe('legacy')
  expect(searchCanvasIndex(index, '物资清单.csv')[0].nodeId).toBe('file')
  expect(searchCanvasIndex(index, '资源表.csv')[0].nodeId).toBe('file')
  expect(searchCanvasIndex(index, '雨夜森林 撤离')[0].nodeId).toBe('audio')
  expect(searchCanvasIndex(index, 'opaque-id')).toEqual([])
})

it('indexes active production prompts and candidate filenames without pulling old job error internals', () => {
  const index = buildCanvasSearchIndex(project({ id: 'board', nodes: [
    node('ai', 'codexNode', { title: '制作导演', instruction: '按照角色设定拆分镜头' }),
    node('video', 'videoGeneration', { title: '新视频', parts: [{ type: 'text', text: '跟随运输车穿过森林' }], templates: [{ nodeId: 'template', text: '电影感长镜头' }], jobs: [{ error: 'private-provider-log' }] }),
    node('production', 'audioProduction', { title: '音效库', drafts: { music: { prompt: '缓慢太空氛围', style: '模拟合成器' } }, candidates: [{ assetId: 'candidate', fileName: '母舰环境.wav' }] }),
  ] }))
  for (const [query, id] of [['拆分镜头', 'ai'], ['运输车', 'video'], ['电影感', 'video'], ['太空氛围 合成器', 'production'], ['母舰环境.wav', 'production']]) expect(searchCanvasIndex(index, query)[0].nodeId).toBe(id)
  expect(searchCanvasIndex(index, 'private-provider-log')).toEqual([])
})

it('finds collapsed offscreen nodes and identifies nested group ancestry without looping on damaged parent cycles', () => {
  const value = project({ id: 'board', nodes: [
    node('outer', 'group', { title: '场景参考', collapsed: true }),
    node('inner', 'group', { title: '植物' }, { parentNode: 'outer' }),
    node('hidden', 'imageNode', { title: '柏树', assetId: 'tree' }, { parentNode: 'inner', hidden: true, position: { x: 90000, y: 90000 } }),
    node('cycle-a', 'group', { title: '循环 A' }, { parentNode: 'cycle-b' }),
    node('cycle-b', 'group', { title: '循环 B' }, { parentNode: 'cycle-a' }),
  ] })
  const before = JSON.stringify(value)
  const index = buildCanvasSearchIndex(value)
  expect(searchCanvasIndex(index, '柏树')[0]).toMatchObject({ nodeId: 'hidden', groupPath: '场景参考 / 植物', typeLabel: '图片' })
  expect(index).toHaveLength(5)
  expect(JSON.stringify(value)).toBe(before)
})

it('scopes matching by board identity even when different boards reuse local node IDs', () => {
  const index = buildCanvasSearchIndex(project(
    { id: 'a', nodes: [node('same', 'editableText', { title: '角色 A', contentHtml: '参考' })] },
    { id: 'b', nodes: [node('same', 'editableText', { title: '角色 B', contentHtml: '参考' })] },
  ))
  expect(searchCanvasIndex(index, '参考').map(result => result.boardId)).toEqual(['a', 'b'])
  expect(searchCanvasIndex(index, '参考', { boardId: 'b' })).toMatchObject([{ boardId: 'b', nodeId: 'same' }])
})

it('supports mixed case, fullwidth text and multiple terms, prioritizing title matches', () => {
  const index = buildCanvasSearchIndex(project({ id: 'board', nodes: [
    node('body', 'editableText', { title: '说明', contentHtml: '<p>Character FLOW 角色</p>' }),
    node('prefix', 'editableText', { title: 'Character FLOW 制作', contentHtml: '' }),
    node('exact', 'editableText', { title: 'ＣＨＡＲＡＣＴＥＲ　ＦＬＯＷ', contentHtml: '' }),
  ] }))
  expect(searchCanvasIndex(index, ' character flow ').map(result => result.nodeId)).toEqual(['exact', 'prefix', 'body'])
  expect(searchCanvasIndex(index, 'character 角色').map(result => result.nodeId)).toEqual(['body'])
  expect(searchCanvasIndex(index, '   ')).toEqual([])
})

it('bounds results and excerpts on large boards with stable ordering', () => {
  const index = buildCanvasSearchIndex(project({ id: 'board', nodes: Array.from({ length: 1000 }, (_, i) => node(`n${i}`, 'editableText', {
    title: `节点 ${i}`, contentHtml: `${'前文'.repeat(200)}目标${'后文'.repeat(200)}`,
  })) }))
  const results = searchCanvasIndex(index, '目标', { limit: 101 })
  expect(results).toHaveLength(101)
  expect(results[0]).toMatchObject({ nodeId: 'n0' })
  expect(results[0].snippet).toContain('目标')
  expect(results[0].snippet.length).toBeLessThan(180)
  expect(results[0]).not.toHaveProperty('fields')
})

describe('malformed optional node data', () => {
  it('does not traverse unknown nested structures or crash on invalid optional arrays', () => {
    const index = buildCanvasSearchIndex(project({ id: 'board', nodes: [node('bad', 'diagramNode', { title: '保留节点', contentHtml: 13, document: { blocks: [null, { type: 'text', html: {} }] }, links: 'wrong', candidates: [undefined] })] }))
    expect(searchCanvasIndex(index, '保留节点')).toHaveLength(1)
  })
})
