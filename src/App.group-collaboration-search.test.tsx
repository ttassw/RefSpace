import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Node } from 'reactflow'
import App from './App'
import { executeCanvasAgentCommand, type CanvasAgentOptions } from './hooks/useCanvasAgent'
import { getDefaultFlowDocument, readCurrentFlowProjectSnapshot, writeCurrentFlowProjectSnapshot,
  type StoredFlowDocument, type StoredFlowProjectSnapshot, type StoredNodeData } from './lib/flowStorage'
import { webRuntimeKernel } from './runtime/webRuntimeKernel'

const memory = vi.hoisted(() => ({ options: null as CanvasAgentOptions | null }))
vi.mock('./hooks/useCanvasAgent', async importOriginal => ({
  ...await importOriginal<typeof import('./hooks/useCanvasAgent')>(),
  useCanvasAgent: (options: CanvasAgentOptions) => {
    memory.options = options
    return { enabled: true, status: 'connected' as const, toggle: () => undefined }
  },
}))
vi.mock('./lib/collaborationHistory', async importOriginal => ({
  ...await importOriginal<typeof import('./lib/collaborationHistory')>(),
  collaborationHistoryStore: { listProject: async () => [], append: async () => undefined },
}))
vi.mock('./lib/collaborationBackup', async importOriginal => ({
  ...await importOriginal<typeof import('./lib/collaborationBackup')>(),
  getCollaborationBackupDirectory: async () => null,
}))
vi.mock('./lib/localFileHandleStorage', async importOriginal => ({
  ...await importOriginal<typeof import('./lib/localFileHandleStorage')>(),
  getRecentProjectDirectoryHandle: async () => ({ status: 'missing' as const }),
}))

const mounted: Array<() => Promise<void>> = []
beforeEach(() => {
  memory.options = null
  window.localStorage.clear()
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Test bridges unavailable'))
})
afterEach(async () => {
  for (const close of mounted.splice(0)) await close()
  vi.restoreAllMocks()
  window.localStorage.clear()
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  window.history.replaceState({}, '', '/')
})

function group(id: string, title: string, parentNode?: string, protectedValue = false, collapsed = false): Node<StoredNodeData> {
  return { id, type: 'groupFrame', parentNode, position: { x: parentNode ? 30 : id === 'g2' ? 640 : 20, y: parentNode ? 270 : 20 },
    style: { width: 520, height: 500 }, data: { title, aiProtected: protectedValue, collapsed, expandedWidth: 520, expandedHeight: 500 } } as Node<StoredNodeData>
}
function text(id: string, title: string, contentHtml: string, parentNode?: string): Node<StoredNodeData> {
  return { id, type: 'editableText', parentNode, position: { x: 40, y: 120 }, style: { width: 300 }, data: { title, contentHtml } }
}
function document(id: string, title: string, nodes: Array<Node<StoredNodeData>>): StoredFlowDocument {
  return { ...getDefaultFlowDocument(id), id, title, nodes, edges: [], viewport: { x: 0, y: 0, zoom: 1 } }
}
function project(documents: StoredFlowDocument[]): StoredFlowProjectSnapshot {
  return { id: 'group-search-project', title: '分组搜索集成验证', updatedAt: '2026-11-04T08:00:00.000Z', folders: [], lastFlowId: documents[0].id,
    boards: documents.map((value, order) => ({ document: value, summary: { id: value.id, title: value.title, updatedAt: value.updatedAt,
      pinned: false, order, nodeCount: value.nodes.length, edgeCount: value.edges.length, previewNodes: [] } })) }
}
function collaborationFixture() {
  return project([document('board-a', '角色开发板', [
    group('g1', '角色工作流'), text('step-a', '角色步骤', '<p>人工可修改的角色正文</p>', 'g1'),
    group('refs', '锁定角色参考', 'g1', true), text('ref-a', '角色参考内容', '<p>参考素材保持不变</p>', 'refs'),
    group('g2', '场景工作流'), text('step-b', '场景步骤', '<p>范围外的场景正文</p>', 'g2'),
  ])])
}
const options = () => { expect(memory.options).not.toBeNull(); return memory.options! }
async function frame() { await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)) }) }
async function until(predicate: () => boolean, message: string) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) return
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) })
  }
  expect(predicate(), message).toBe(true)
}
async function mountEditor(snapshot?: StoredFlowProjectSnapshot, boardId = 'board-a', readOnly = false) {
  if (snapshot) expect(writeCurrentFlowProjectSnapshot(snapshot)).toBe(true)
  window.history.replaceState({}, '', `/flow?id=${boardId}${readOnly ? '&readonly=1' : ''}`)
  const container = window.document.createElement('div')
  window.document.body.append(container)
  const root = createRoot(container)
  let closed = false
  const close = async () => { if (!closed) { closed = true; await act(async () => root.unmount()); container.remove() } }
  mounted.push(close)
  await act(async () => root.render(<BrowserRouter><App /></BrowserRouter>))
  await until(() => memory.options?.getState().boardId === boardId, '目标白板应通过正式App恢复入口加载')
  const button = (name: string) => [...container.querySelectorAll<HTMLButtonElement>('button')].find(item => item.textContent?.trim() === name || item.getAttribute('aria-label') === name)!
  const click = async (name: string) => { expect(button(name), name).toBeTruthy(); await act(async () => button(name).click()) }
  const type = async (input: HTMLInputElement, value: string) => {
    expect(input).toBeTruthy()
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  return { container, button, click, type, close }
}
function requestUpdate(id: string, textValue: string) {
  const current = options()
  return { id: crypto.randomUUID(), projectId: current.projectId, boardId: current.boardId, sessionId: current.sessionId,
    deadline: Date.now() + 30000, method: 'apply' as const,
    params: { expectedVersion: current.getState().version, update: [{ id, text: textValue }] } }
}
async function editText(ui: Awaited<ReturnType<typeof mountEditor>>, id: string, html: string) {
  const node = ui.container.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)!
  expect(node).toBeTruthy()
  const preview = node.querySelector<HTMLElement>('.editable-node__content--preview')!
  expect(preview).toBeTruthy()
  await act(async () => { preview.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })) })
  await frame()
  const content = node.querySelector<HTMLElement>('.editable-node__content--editing')!
  expect(content).toBeTruthy()
  await act(async () => { content.innerHTML = html; content.dispatchEvent(new Event('input', { bubbles: true })); content.blur() })
}

it('enforces the human-selected group in the real App and preserves all nodes on rejected AI writes', async () => {
  const ui = await mountEditor(collaborationFixture())
  await ui.click('打开 AI 协作')
  const heldOptions = options()
  const previousVersion = options().getState().version
  await ui.click('仅允许AI修改：角色工作流')
  expect(options().getState().collaboration?.groupId).toBe('g1')
  expect(options().getState().version).not.toBe(previousVersion)
  expect(heldOptions.getState().collaboration?.groupId).toBe('g1')
  expect(heldOptions.getState().version).toBe(options().getState().version)
  const before = structuredClone(options().getState().nodes)
  await act(async () => { await expect(executeCanvasAgentCommand(requestUpdate('step-b', '不应写入范围外'), options(), () => true)).rejects.toThrow() })
  expect(options().getState().nodes).toEqual(before)
  await act(async () => { await expect(executeCanvasAgentCommand(requestUpdate('ref-a', '不应写入参考'), options(), () => true)).rejects.toThrow() })
  expect(options().getState().nodes).toEqual(before)
  expect(JSON.stringify(webRuntimeKernel.getState().boardState['board-a'].document)).not.toContain('不应写入')

  await act(async () => { await executeCanvasAgentCommand(requestUpdate('step-a', 'AI 在授权组内更新成功'), options(), () => true) })
  expect(JSON.stringify(options().getState().nodes.find(node => node.id === 'step-a')?.data)).toContain('AI 在授权组内更新成功')
  expect(JSON.stringify(options().getState().nodes.find(node => node.id === 'step-b')?.data)).toContain('范围外的场景正文')
})

it('blocks protected descendants for AI while preserving the selected scope and permitting human edits and unprotection', async () => {
  const ui = await mountEditor(collaborationFixture())
  await ui.click('打开 AI 协作')
  await ui.click('仅允许AI修改：角色工作流')
  const protection = ui.container.querySelector<HTMLInputElement>('[aria-label="保护参考组：角色工作流"]')!
  await act(async () => protection.click())
  expect(options().getState().collaboration?.groupId).toBe('g1')
  expect(options().getState().collaboration?.protectedGroupIds).toContain('g1')
  expect(ui.container.textContent).toContain('当前组已受保护，AI 无法修改')
  expect(ui.container.querySelector('.react-flow__node[data-id="g1"] .ai-protected-badge')?.textContent).toBe('AI保护')
  const before = structuredClone(options().getState().nodes)
  await act(async () => { await expect(executeCanvasAgentCommand(requestUpdate('step-a', 'AI 不可改保护组'), options(), () => true)).rejects.toThrow() })
  expect(options().getState().nodes).toEqual(before)
  await ui.click('关闭AI协作')
  await editText(ui, 'step-a', '<p>人工仍可编辑受保护参考组</p>')
  expect(JSON.stringify(options().getState().nodes.find(node => node.id === 'step-a')?.data)).toContain('人工仍可编辑受保护参考组')
  await ui.click('打开 AI 协作')
  await act(async () => ui.container.querySelector<HTMLInputElement>('[aria-label="保护参考组：角色工作流"]')!.click())
  expect(options().getState().collaboration?.protectedGroupIds).not.toContain('g1')
  expect(options().getState().collaboration?.protectedGroupIds).toContain('refs')
  expect(ui.container.querySelector('.react-flow__node[data-id="g1"] .ai-protected-badge')).toBeNull()
  await act(async () => { await executeCanvasAgentCommand(requestUpdate('step-a', '人工解除保护后 AI 可写'), options(), () => true) })
  expect(JSON.stringify(options().getState().nodes.find(node => node.id === 'step-a')?.data)).toContain('人工解除保护后 AI 可写')
})

it('persists reference protection through real recovery storage and App remount but resets the session scope', async () => {
  const ui = await mountEditor(collaborationFixture())
  await ui.click('打开 AI 协作')
  await ui.click('仅允许AI修改：角色工作流')
  await act(async () => ui.container.querySelector<HTMLInputElement>('[aria-label="保护参考组：场景工作流"]')!.click())
  await act(async () => { window.dispatchEvent(new Event('pagehide')); await Promise.resolve() })
  await ui.close()
  const persisted = readCurrentFlowProjectSnapshot()
  expect(persisted?.boards).toHaveLength(1)
  expect((persisted?.boards[0].document.nodes.find(node => node.id === 'g2')?.data as { aiProtected?: boolean }).aiProtected).toBe(true)
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  const reopened = await mountEditor()
  expect(options().getState().collaboration?.groupId).toBeNull()
  expect(options().getState().collaboration?.protectedGroupIds).toEqual(expect.arrayContaining(['g2', 'refs']))
  await reopened.click('打开 AI 协作')
  expect(reopened.button('整张白板').getAttribute('aria-pressed')).toBe('true')
  expect(reopened.container.querySelector<HTMLInputElement>('[aria-label="保护参考组：场景工作流"]')?.checked).toBe(true)
  await act(async () => { await expect(executeCanvasAgentCommand(requestUpdate('step-b', '重开后仍不可改'), options(), () => true)).rejects.toThrow() })
})

it('searches collapsed nodes in the current board and expands and selects the actual target', async () => {
  const snapshot = project([document('board-a', '当前折叠板', [group('folded', '折叠组', undefined, false, true),
    text('hidden-a', '折叠中的任务', '<p>独有本板正文词 https://example.com/asset-table</p>', 'folded')])])
  const ui = await mountEditor(snapshot)
  expect((options().getState().nodes.find(node => node.id === 'folded')?.data as { collapsed?: boolean }).collapsed).toBe(true)
  await ui.click('搜索画布')
  await ui.type(ui.container.querySelector<HTMLInputElement>('[aria-label="搜索画布内容"]')!, '独有本板正文词')
  await until(() => Boolean(ui.button('定位节点：折叠中的任务（当前折叠板）')), '搜索应该命中折叠组正文')
  await ui.click('定位节点：折叠中的任务（当前折叠板）')
  await frame()
  expect(options().getState().selectedNodeIds).toContain('hidden-a')
  expect((options().getState().nodes.find(node => node.id === 'folded')?.data as { collapsed?: boolean }).collapsed).toBe(false)
  expect(new URL(window.location.href).searchParams.get('id')).toBe('board-a')
  expect(ui.container.querySelector('[aria-label="画布搜索"]')).toBeNull()
})

it('locates a project-wide result through Page navigation, expands nested target groups and preserves source content', async () => {
  const snapshot = project([
    document('board-a', '源工作板', [text('source-a', '源内容', '<p>跨板定位不能覆盖这段源正文</p>')]),
    document('board-b', '目标工作板', [group('outer', '折叠外组', undefined, false, true), group('inner', '折叠内组', 'outer', false, true),
      text('target-b', '跨板隐藏任务', '<p>跨板唯一检索词</p>', 'inner')]),
  ])
  const ui = await mountEditor(snapshot)
  await ui.click('搜索画布')
  await ui.type(ui.container.querySelector<HTMLInputElement>('[aria-label="搜索画布内容"]')!, '跨板唯一检索词')
  expect(ui.container.textContent).toContain('没有找到匹配的节点')
  await ui.click('整个项目')
  await until(() => Boolean(ui.button('定位节点：跨板隐藏任务（目标工作板）')), '整个项目应该命中其他白板未挂载节点')
  await ui.click('定位节点：跨板隐藏任务（目标工作板）')
  await until(() => options().getState().boardId === 'board-b' && options().getState().selectedNodeIds.includes('target-b'), '跨板定位应选中目标节点')
  expect(new URL(window.location.href).searchParams.get('id')).toBe('board-b')
  for (const id of ['outer', 'inner']) expect((options().getState().nodes.find(node => node.id === id)?.data as { collapsed?: boolean }).collapsed).toBe(false)
  expect(JSON.stringify(webRuntimeKernel.getState().boardState['board-a'].document)).toContain('跨板定位不能覆盖这段源正文')
  expect(JSON.stringify(options().getState().nodes)).toContain('跨板唯一检索词')
  expect(webRuntimeKernel.getState().projectSnapshot?.boards).toHaveLength(2)
})

it('preserves read-only navigation while temporarily expanding a cross-board result without persisting view changes', async () => {
  const snapshot = project([
    document('board-a', '只读源板', [text('source-a', '源内容', '<p>只读源正文始终保留</p>')]),
    document('board-b', '只读目标板', [group('outer', '折叠外组', undefined, false, true), group('inner', '折叠内组', 'outer', false, true),
      text('target-b', '只读隐藏任务', '<p>只读跨板检索词</p>', 'inner')]),
  ])
  const ui = await mountEditor(snapshot, 'board-a', true)
  const persistedBefore = structuredClone(readCurrentFlowProjectSnapshot())
  expect(options().getState().readOnly).toBe(true)
  await ui.click('搜索画布')
  await ui.type(ui.container.querySelector<HTMLInputElement>('[aria-label="搜索画布内容"]')!, '只读跨板检索词')
  await ui.click('整个项目')
  await until(() => Boolean(ui.button('定位节点：只读隐藏任务（只读目标板）')), '只读搜索应该命中其他白板')
  await ui.click('定位节点：只读隐藏任务（只读目标板）')
  await until(() => options().getState().boardId === 'board-b' && options().getState().selectedNodeIds.includes('target-b'), '只读跨板定位应选中目标节点')
  const url = new URL(window.location.href)
  expect(url.searchParams.get('id')).toBe('board-b')
  expect(url.searchParams.get('readonly')).toBe('1')
  expect(options().getState().readOnly).toBe(true)
  for (const id of ['outer', 'inner']) expect((options().getState().nodes.find(node => node.id === id)?.data as { collapsed?: boolean }).collapsed).toBe(false)
  expect(ui.container.querySelector('.react-flow__node[data-id="target-b"]')?.classList.contains('selected')).toBe(true)
  expect(readCurrentFlowProjectSnapshot()).toEqual(persistedBefore)
  await ui.close()
  const persistedAfter = readCurrentFlowProjectSnapshot()
  expect(persistedAfter).toEqual(persistedBefore)
  for (const id of ['outer', 'inner']) expect((persistedAfter?.boards[1].document.nodes.find(node => node.id === id)?.data as { collapsed?: boolean }).collapsed).toBe(true)
  expect(JSON.stringify(persistedAfter?.boards[0].document)).toContain('只读源正文始终保留')
  expect(JSON.stringify(persistedAfter?.boards[1].document)).toContain('只读跨板检索词')
})
