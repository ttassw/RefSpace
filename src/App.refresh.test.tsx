import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, HashRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { createProjectInParentDirectory } from './lib/browserProjectDirectorySafety'
import { createRealE2eDirectory } from './test/nodeFileSystemAccess'
import { getDefaultFlowDocument, writeFlowDocument, readCurrentFlowProjectSnapshot, clearCurrentFlowProjectSnapshot } from './lib/flowStorage'
import { writePersistedProjectInfo } from './pages/FlowEditor'
import { loadProjectFromDirectory } from './lib/projectDirectoryStorage'
import { webRuntimeKernel } from './runtime/webRuntimeKernel'

const restore = vi.hoisted(() => ({ handle: null as FileSystemDirectoryHandle | null, gate: null as Promise<void> | null }))
vi.mock('./lib/localFileHandleStorage', async importOriginal => ({
  ...await importOriginal<typeof import('./lib/localFileHandleStorage')>(),
  getProjectFileHandle: vi.fn(async () => null),
  getRecentProjectDirectoryHandle: vi.fn(async () => {
    if (restore.gate) await restore.gate
    return restore.handle ? { status: 'found', handle: restore.handle } : { status: 'missing' }
  }),
  setRecentProjectDirectoryHandle: vi.fn(async () => ({ status: 'stored' })),
  setProjectFileHandle: vi.fn(async () => undefined),
  setRecentProjectFileHandle: vi.fn(async () => undefined),
}))
const cleanup: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const fn of cleanup.splice(0)) await fn()
  restore.handle = null; restore.gate = null
  
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  vi.restoreAllMocks(); window.localStorage.clear(); window.history.replaceState({}, '', '/')
})
it.each([{ hash: false, foreignRuntime: false }, { hash: true, foreignRuntime: false }, { hash: false, foreignRuntime: true }, { hash: true, foreignRuntime: true }])('never flashes an unrelated draft during a cold directory reload (hash=$hash, foreign=$foreignRuntime)', async ({ hash, foreignRuntime }) => {
  window.localStorage.clear()
  
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  const temp = await createRealE2eDirectory()
  const savedDocument = { ...getDefaultFlowDocument('saved-board'), title: '我的已保存白板', nodes: [{ id: 'saved-note', type: 'editableText', position: { x: 20, y: 30 }, data: { title: '原内容', contentHtml: '<p>保存内容</p>' } }] }
  const created = await createProjectInParentDirectory({ parentDirectoryHandle: temp.handle, projectName: 'reload', projectId: 'saved-project', initialDocument: savedDocument })
  if (created.status !== 'success') throw new Error(created.status)
  restore.handle = Object.assign(created.directoryHandle, { queryPermission: async () => 'granted' as const, requestPermission: async () => 'granted' as const })
  let release!: () => void
  restore.gate = new Promise(resolve => { release = resolve })
  // Old legacy browser records must never masquerade as the requested directory project.
  writeFlowDocument({ ...getDefaultFlowDocument('old-draft'), title: '新建流程白板' })
  if (foreignRuntime) {
    const foreignDocument = { ...getDefaultFlowDocument('old-draft'), title: '新建流程白板' }
    webRuntimeKernel.dispatchRuntimeAction({ type: 'HYDRATE_RUNTIME', documents: [foreignDocument], snapshot: {
      id: 'foreign-project', title: '另一项目', updatedAt: foreignDocument.updatedAt, lastFlowId: foreignDocument.id, folders: [],
      boards: [{ document: foreignDocument, summary: { id: foreignDocument.id, title: foreignDocument.title, updatedAt: foreignDocument.updatedAt, pinned: false, order: 0, nodeCount: 1, edgeCount: 0, previewNodes: [] } }],
    } })
  }
  writePersistedProjectInfo({ id: 'saved-project', title: '我的项目' })
  window.history.replaceState({}, '', hash ? '/#/flow?id=saved-board' : '/flow?id=saved-board')
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Bridges unavailable'))
  const container = document.createElement('div'); document.body.append(container)
  let root = createRoot(container)
  cleanup.push(async () => { await act(async () => root.unmount()); container.remove() })
  cleanup.push(temp.cleanup)
  const flashed: string[] = []
  const observe = () => { if (container.textContent?.includes('新建流程白板') || container.querySelector<HTMLInputElement>('.flow-title-input')?.value === '新建流程白板') flashed.push('draft') }
  const observer = new MutationObserver(observe); observer.observe(container, { childList: true, subtree: true, attributes: true })
  cleanup.push(async () => observer.disconnect())
  const Router = hash ? HashRouter : BrowserRouter
  await act(async () => root.render(<Router><App /></Router>))
  observe()
  const addText = [...container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.getAttribute('aria-label') === '添加文字节点')!
  const loadingCanEdit = !!addText && !addText.disabled
  // Do not abort before releasing the gate, so cleanup never strands asynchronous restore work.
  await act(async () => { release(); restore.gate = null })
  for (let n = 0; n < 100 && container.querySelector<HTMLInputElement>('.flow-title-input')?.value !== '我的已保存白板'; n++) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  }
  expect(container.querySelector<HTMLInputElement>('.flow-title-input')?.value).toBe('我的已保存白板')
  expect(container.querySelectorAll('.flow-sidebar__item')).toHaveLength(1)
  expect(flashed).toEqual([])
  expect(loadingCanEdit).toBe(false)
  expect(container.textContent).toContain('保存内容')
  expect(window.location.href).toContain('saved-board')
  expect((await loadProjectFromDirectory(created.directoryHandle)).snapshot.boards.map(board => board.document.id)).toEqual(['saved-board'])
  expect(readCurrentFlowProjectSnapshot()?.boards.some(board => board.document.id === 'old-draft')).not.toBe(true)
  for (let reload = 0; reload < 2; reload++) {
    await act(async () => root.unmount())
    
    webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
    // A clean directory save can legitimately clear its browser recovery slot.
    clearCurrentFlowProjectSnapshot('saved-project')
    restore.gate = new Promise(resolve => { release = resolve })
    root = createRoot(container)
    await act(async () => root.render(<Router><App /></Router>))
    observe()
    await act(async () => { release(); restore.gate = null })
    for (let n = 0; n < 100 && container.querySelector<HTMLInputElement>('.flow-title-input')?.value !== '我的已保存白板'; n++) {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
    }
    expect(container.querySelectorAll('.flow-sidebar__item')).toHaveLength(1)
    expect(container.textContent).toContain('保存内容')
    expect(window.location.href).toContain('saved-board')
    expect(flashed).toEqual([])
  }
  const reopened = await loadProjectFromDirectory(created.directoryHandle)
  expect(reopened.snapshot.boards.map(board => board.document.id)).toEqual(['saved-board'])
  expect(reopened.snapshot.boards[0].document.nodes).toHaveLength(1)
  expect(reopened.snapshot.boards[0].document.nodes).toMatchObject(savedDocument.nodes)
})
