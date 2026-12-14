import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import type { CollaborationHistoryEntry } from './lib/collaborationHistory'
import { writeCurrentFlowProjectSnapshot } from './lib/flowStorage'
import { executeCanvasAgentCommand, type CanvasAgentOptions } from './hooks/useCanvasAgent'
import { webRuntimeKernel } from './runtime/webRuntimeKernel'
import { createRealE2eDirectory } from './test/nodeFileSystemAccess'
import { loadProjectFromDirectory } from './lib/projectDirectoryStorage'
import { PROJECT_SAVE_TRANSACTION_FILENAME } from './lib/projectPersistenceRecovery'
import type { RecentProjectDirectoryHandleReadResult } from './lib/localFileHandleStorage'

const memory = vi.hoisted(() => ({
  records: new Map<string, CollaborationHistoryEntry>(), options: null as CanvasAgentOptions | null,
  directoryHandles: new Map<string, FileSystemDirectoryHandle>(),
  failNextAppend: false, appendGate: null as Promise<void> | null, appendCalls: 0,
}))
vi.mock('./lib/collaborationHistory', async importOriginal => {
  const actual = await importOriginal<typeof import('./lib/collaborationHistory')>()
  return { ...actual, collaborationHistoryStore: {
    listProject: async (projectId: string) => actual.limitCollaborationHistory([...memory.records.values()].filter(entry => entry.projectId === projectId)).map(entry => structuredClone(entry)),
    append: async (entry: CollaborationHistoryEntry) => {
      memory.appendCalls += 1
      if (memory.failNextAppend) { memory.failNextAppend = false; throw new Error('history quota full') }
      const gate = memory.appendGate
      if (gate) await gate
      const key = JSON.stringify([entry.projectId, entry.id])
      if (memory.records.has(key)) return
      const retained = actual.limitCollaborationHistory([...memory.records.values()].filter(item => item.projectId === entry.projectId).concat(structuredClone(entry)))
      for (const [id, item] of memory.records) if (item.projectId === entry.projectId) memory.records.delete(id)
      for (const item of retained) memory.records.set(JSON.stringify([item.projectId, item.id]), item)
    },
  } }
})
vi.mock('./hooks/useCanvasAgent', async importOriginal => {
  const actual = await importOriginal<typeof import('./hooks/useCanvasAgent')>()
  return { ...actual, useCanvasAgent: (options: CanvasAgentOptions) => {
    memory.options = options
    return { enabled: true, status: 'connected' as const, toggle: () => undefined }
  } }
})
vi.mock('./lib/collaborationBackup', async importOriginal => ({
  ...await importOriginal<typeof import('./lib/collaborationBackup')>(),
  getCollaborationBackupDirectory: vi.fn(async () => null),
}))
vi.mock('./lib/localFileHandleStorage', async importOriginal => ({
  ...await importOriginal<typeof import('./lib/localFileHandleStorage')>(),
  // Persist the capability across remounts; all directory contents still use the real temporary filesystem.
  setRecentProjectDirectoryHandle: async (projectId: string, handle: FileSystemDirectoryHandle) => {
    memory.directoryHandles.set(projectId, handle)
    return { status: 'stored' as const }
  },
  getRecentProjectDirectoryHandle: async (projectId: string): Promise<RecentProjectDirectoryHandleReadResult> => {
    const handle = memory.directoryHandles.get(projectId)
    return handle ? { status: 'found', handle: handle as Extract<RecentProjectDirectoryHandleReadResult, { status: 'found' }>['handle'] } : { status: 'missing' }
  },
}))

const mounted: Array<() => Promise<void>> = []
beforeEach(() => {
  memory.records.clear(); memory.directoryHandles.clear(); memory.options = null; memory.failNextAppend = false; memory.appendGate = null; memory.appendCalls = 0
  window.localStorage.clear(); webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Bridges unavailable'))
})
afterEach(async () => {
  for (const close of mounted.splice(0)) await close()
  vi.unstubAllGlobals(); vi.restoreAllMocks()
  window.localStorage.clear(); webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  window.history.replaceState({}, '', '/')
})

async function mountEditor(url = '/flow/new?fresh=1') {
  window.history.replaceState({}, '', url)
  const container = document.createElement('div'); document.body.append(container)
  const root = createRoot(container)
  let closed = false
  const close = async () => { if (!closed) { closed = true; await act(async () => root.unmount()); container.remove() } }
  mounted.push(close)
  await act(async () => root.render(<BrowserRouter><App /></BrowserRouter>))
  const button = (name: string) => [...container.querySelectorAll('button')].find(item => item.textContent?.trim() === name || item.getAttribute('aria-label') === name || item.querySelector('.flow-sidebar__file-menu-title')?.textContent === name || item.querySelector('span')?.textContent === name)!
  const click = async (name: string) => { expect(button(name), name).toBeTruthy(); await act(async () => button(name).click()) }
  const type = async (input: HTMLInputElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  if (button('展开工具栏')) await click('展开工具栏')
  return { container, button, click, type, close }
}
const records = () => [...memory.records.values()].sort((left, right) => right.createdAt.localeCompare(left.createdAt))
const options = () => { expect(memory.options).not.toBeNull(); return memory.options! }
function command(title = 'AI 新增') {
  const current = options()
  return { id: crypto.randomUUID(), projectId: current.projectId, boardId: current.boardId, sessionId: current.sessionId,
    deadline: Date.now() + 30000, method: 'apply' as const,
    params: { expectedVersion: current.getState().version, insert: [{ type: 'text', title, text: 'AI 实际写入内容' }] } }
}
async function editFirstText(ui: Awaited<ReturnType<typeof mountEditor>>, html: string) {
  const preview = ui.container.querySelector<HTMLElement>('.editable-node__content--preview')!
  await act(async () => preview.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
  await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)) })
  const content = ui.container.querySelector<HTMLElement>('.editable-node__content--editing')!
  expect(content).toBeTruthy()
  await act(async () => { content.innerHTML = html; content.dispatchEvent(new Event('input', { bubbles: true })); content.blur() })
}
async function selectTextChange(ui: Awaited<ReturnType<typeof mountEditor>>, before: string, after: string) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const target = records().find(entry => JSON.stringify(entry.before).includes(before) && JSON.stringify(entry.after).includes(after))
    const time = target && [...ui.container.querySelectorAll<HTMLTimeElement>('.collaboration-history__record time')].find(item => item.dateTime === target.createdAt)
    const button = time?.closest<HTMLButtonElement>('.collaboration-history__record')
    if (button) { await act(async () => button.click()); return }
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) })
  }
  throw new Error(`未找到正文改动记录：${before} → ${after}`)
}

it('shows human before/after text and keeps persisted records after a real App unmount and recovery reload', async () => {
  const ui = await mountEditor()
  await ui.click('添加文字节点')
  await editFirstText(ui, '<p>人工修改前的正文</p>')
  const before = '人工修改前的正文'
  await ui.click('打开协作历史'); await ui.click('关闭协作历史')
  await editFirstText(ui, '<p>人工修改后的正文</p>')
  await ui.click('打开协作历史')
  await selectTextChange(ui, before, '人工修改后的正文')
  const history = ui.container.querySelector('[aria-label="协作历史"]')!
  expect(history.querySelector('.collaboration-history__actor--human')).toBeTruthy()
  const comparison = history.querySelector('.collaboration-history__comparison')!
  expect(comparison.textContent).toContain(before)
  expect(comparison.textContent).toContain('人工修改后的正文')
  const entryIds = records().map(entry => entry.id), state = options().getState()
  await act(async () => { window.dispatchEvent(new Event('pagehide')); await Promise.resolve() })
  // Seed the ordinary recovery launch; history itself is read only from the persistent store after remount.
  const document = records().find(entry => entry.boardId === state.boardId)!.after
  expect(writeCurrentFlowProjectSnapshot({ id: state.projectId, title: '协作历史测试', updatedAt: document.updatedAt,
    folders: [], lastFlowId: document.id, boards: [{ document, summary: { id: document.id, title: document.title,
      updatedAt: document.updatedAt, pinned: false, order: 0, nodeCount: document.nodes.length, edgeCount: document.edges.length, previewNodes: [] } }] })).toBe(true)
  await ui.close()
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  const reopened = await mountEditor(`/flow?id=${state.boardId}`)
  await reopened.click('打开协作历史')
  expect(records().map(entry => entry.id)).toEqual(entryIds)
  expect(reopened.container.querySelector('[aria-label="记录详情"]')?.textContent).toContain('人工修改后的正文')
})

it('executes a real MCP text plan only after a durable beforeApply checkpoint and records the AI batch', async () => {
  const ui = await mountEditor()
  const current = options(), request = command()
  let result!: Awaited<ReturnType<typeof executeCanvasAgentCommand>>
  await act(async () => { result = await executeCanvasAgentCommand(request, current, () => true) })
  expect(result).toMatchObject({ createdIds: [expect.any(String)] })
  expect(ui.container.textContent).toContain('AI 实际写入内容')
  await ui.click('打开协作历史')
  const checkpoint = records().find(entry => entry.reason === 'checkpoint')!
  const applied = records().find(entry => entry.actor === 'ai' && entry.changes.some(change => change.kind === 'added'))!
  expect(checkpoint).toMatchObject({ actor: 'ai', summary: 'AI 修改前恢复点', changes: [] })
  expect(checkpoint.before).toEqual(checkpoint.after)
  expect(applied.before.nodes).toHaveLength(0); expect(applied.after.nodes).toHaveLength(1)
  expect(ui.container.querySelector('.collaboration-history__actor--ai')).toBeTruthy()
})

it('restores the selected before snapshot through the real Page and keeps both boards after an immediate reload', async () => {
  const ui = await mountEditor()
  await ui.click('添加文字节点')
  await editFirstText(ui, '<p>恢复点里的原正文</p>')
  const originalText = '恢复点里的原正文'
  await ui.click('打开协作历史'); await ui.click('关闭协作历史')
  await editFirstText(ui, '<p>原白板必须保留的新内容</p>')
  await ui.click('打开协作历史')
  await selectTextChange(ui, originalText, '原白板必须保留的新内容')
  const original = options().getState()
  await ui.click('恢复修改前为新白板')
  const runtime = webRuntimeKernel.getState()
  expect(runtime.projectSnapshot?.boards).toHaveLength(2)
  const recovered = runtime.projectSnapshot?.boards.find(board => board.document.id !== original.boardId)
  expect(recovered, ui.container.textContent).toBeTruthy()
  expect(recovered!.document.title).toContain('恢复副本')
  expect(JSON.stringify(recovered!.document)).toContain(originalText)
  expect(JSON.stringify(recovered!.document)).not.toContain('原白板必须保留的新内容')
  expect(JSON.stringify(runtime.boardState[original.boardId]?.document)).toContain('原白板必须保留的新内容')
  expect(ui.container.querySelector('.editable-node__content')?.textContent).toBe(originalText)
  expect([...ui.container.querySelectorAll('.flow-sidebar__item-title')].map(item => item.textContent)).toEqual(expect.arrayContaining([original.title, recovered!.document.title]))
  expect(new URL(window.location.href).searchParams.get('id')).toBe(recovered!.document.id)

  // The Page restore path must persist its own merged snapshot before navigation/unmount.
  // Do not seed recovery storage here: doing so would hide the lost-new-board regression.
  const restoredId = recovered!.document.id
  await ui.close()
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  const reopened = await mountEditor(`/flow?id=${restoredId}`)
  for (let attempt = 0; attempt < 150 && options().getState().boardId !== restoredId; attempt += 1) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  }
  expect(options().getState().boardId).toBe(restoredId)
  expect(reopened.container.querySelector('.editable-node__content')?.textContent).toBe(originalText)
  const reloaded = webRuntimeKernel.getState()
  expect(reloaded.projectSnapshot?.lastFlowId).toBe(restoredId)
  expect(reloaded.projectSnapshot?.boards).toHaveLength(2)
  expect(JSON.stringify(reloaded.boardState[original.boardId]?.document)).toContain('原白板必须保留的新内容')
  expect([...reopened.container.querySelectorAll('.flow-sidebar__item-title')].map(item => item.textContent)).toEqual(expect.arrayContaining([original.title, recovered!.document.title]))

  // A second restore must not reopen the previous recovered board after reload.
  await reopened.click('打开协作历史'); await reopened.click('整个项目')
  await selectTextChange(reopened, originalText, '原白板必须保留的新内容')
  await reopened.click('恢复修改前为新白板')
  const secondRestore = webRuntimeKernel.getState().projectSnapshot?.boards.find(board => board.document.id !== original.boardId && board.document.id !== restoredId)
  expect(secondRestore).toBeTruthy()
  const secondId = secondRestore!.document.id
  await reopened.close()
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  const reopenedAgain = await mountEditor(`/flow?id=${secondId}`)
  expect(options().getState().boardId).toBe(secondId)
  expect(webRuntimeKernel.getState().projectSnapshot?.lastFlowId).toBe(secondId)
  expect(webRuntimeKernel.getState().projectSnapshot?.boards).toHaveLength(3)
  expect(reopenedAgain.container.querySelector('.editable-node__content')?.textContent).toBe(originalText)
  expect(JSON.stringify(webRuntimeKernel.getState().boardState[original.boardId]?.document)).toContain('原白板必须保留的新内容')
})

it('rejects the MCP apply when its pre-change checkpoint cannot persist and leaves the board intact', async () => {
  const ui = await mountEditor()
  const current = options(), before = current.getState()
  memory.failNextAppend = true
  await act(async () => { await expect(executeCanvasAgentCommand(command(), current, () => true)).rejects.toThrow('history quota full') })
  expect(options().getState().nodes).toEqual(before.nodes)
  expect(ui.container.querySelectorAll('.react-flow__node')).toHaveLength(0)
  expect(ui.container.textContent).not.toContain('AI 实际写入内容')
})

it('rechecks the command version after awaiting persistence and preserves intervening human input', async () => {
  const ui = await mountEditor()
  let release!: () => void
  memory.appendGate = new Promise(resolve => { release = resolve })
  const current = options()
  let task!: Promise<unknown>
  await act(async () => {
    task = executeCanvasAgentCommand(command(), current, () => true)
    void task.catch(() => undefined)
    await Promise.resolve()
  })
  expect(memory.appendCalls).toBeGreaterThan(0)
  await ui.type(ui.container.querySelector<HTMLInputElement>('.flow-title-input')!, '等待期间的人工标题')
  await act(async () => { release(); await expect(task).rejects.toThrow('version-conflict') })
  expect(ui.container.querySelector<HTMLInputElement>('.flow-title-input')!.value).toBe('等待期间的人工标题')
  expect(ui.container.querySelectorAll('.react-flow__node')).toHaveLength(0)
})

it('formally saves both the source and recovered board before Page navigation and reloads the recovered ID', async () => {
  const ui = await mountEditor()
  const directory = await createRealE2eDirectory()
  mounted.push(directory.cleanup)
  vi.stubGlobal('showDirectoryPicker', vi.fn(async () => Object.assign(directory.handle, {
    queryPermission: vi.fn(async () => 'granted'), requestPermission: vi.fn(async () => 'granted'),
  })))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  await ui.click('添加文字节点')
  const beforeText = '正式目录里的修改前正文', afterText = 'AI 修改后的源板正文'
  await editFirstText(ui, `<p>${beforeText}</p>`)
  await ui.click('文件系统'); await ui.click('保存项目'); await ui.click('项目另存为')
  for (let attempt = 0; attempt < 150 && !ui.container.querySelector('.flow-save-feedback--manual'); attempt += 1) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  }
  expect(ui.container.querySelector('.flow-save-feedback--manual'), ui.container.textContent).toBeTruthy()
  const initiallySaved = await loadProjectFromDirectory(directory.handle)
  expect(initiallySaved.snapshot.boards).toHaveLength(1)
  const sourceId = initiallySaved.snapshot.boards[0].document.id
  const sourceNodeId = initiallySaved.snapshot.boards[0].document.nodes[0].id
  expect(JSON.stringify(initiallySaved.snapshot.boards[0].document)).toContain(beforeText)

  const current = options()
  const request = { ...command(), params: { expectedVersion: current.getState().version,
    update: [{ id: sourceNodeId, text: afterText }],
    insert: [{ type: 'text', title: 'AI 新增并保留', text: '这段新增内容保留在原白板' }] } }
  await act(async () => { await executeCanvasAgentCommand(request, current, () => true) })
  await ui.click('打开协作历史')
  await selectTextChange(ui, beforeText, afterText)
  await ui.click('恢复修改前为新白板')
  for (let attempt = 0; attempt < 150 && new URL(window.location.href).searchParams.get('id') === sourceId; attempt += 1) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  }
  const restoredId = new URL(window.location.href).searchParams.get('id')
  expect(restoredId, ui.container.textContent).toMatch(/^recovery-board-/)
  const saved = await loadProjectFromDirectory(directory.handle)
  expect(memory.directoryHandles.has(saved.snapshot.id)).toBe(true)
  expect(saved.snapshot.boards).toHaveLength(2)
  const source = saved.snapshot.boards.find(board => board.document.id === sourceId)!.document
  const restored = saved.snapshot.boards.find(board => board.document.id === restoredId)!.document
  expect(source.nodes).toHaveLength(2)
  expect(JSON.stringify(source.nodes.find(node => node.id === sourceNodeId)?.data)).toContain(afterText)
  expect(JSON.stringify(source)).toContain('这段新增内容保留在原白板')
  expect(restored.nodes).toHaveLength(1)
  expect(JSON.stringify(restored)).toContain(beforeText)
  expect(JSON.stringify(restored)).not.toContain(afterText)
  expect(JSON.stringify(restored)).not.toContain('AI 新增并保留')
  await expect(directory.handle.getFileHandle(PROJECT_SAVE_TRANSACTION_FILENAME)).rejects.toMatchObject({ name: 'NotFoundError' })
  expect([...ui.container.querySelectorAll('.flow-sidebar__item-title')]).toHaveLength(2)

  // No recovery cache is seeded: the production restore/save path owns refresh survival.
  await ui.close()
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  const reopened = await mountEditor(`/flow?id=${restoredId}`)
  for (let attempt = 0; attempt < 150 && options().getState().boardId !== restoredId; attempt += 1) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  }
  expect(options().getState().boardId).toBe(restoredId)
  expect(reopened.container.querySelector('.editable-node__content')?.textContent).toBe(beforeText)
  expect(JSON.stringify(webRuntimeKernel.getState().boardState[sourceId]?.document)).toContain(afterText)
  await reopened.close()
}, 15000)
