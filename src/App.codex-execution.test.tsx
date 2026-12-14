import { act, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { runCodexNode, type RunCodexNodeResult } from './lib/runCodexNode'
import { projectSaveSession } from './lib/projectSaveSession'
import { webRuntimeKernel } from './runtime/webRuntimeKernel'
import { createRealE2eDirectory } from './test/nodeFileSystemAccess'
import { loadProjectFromDirectory } from './lib/projectDirectoryStorage'

vi.mock('./lib/runCodexNode', () => ({ runCodexNode: vi.fn() }))

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.mocked(runCodexNode).mockReset()
  window.localStorage.clear()
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  window.history.replaceState({}, '', '/')
})

async function mountEditor() {
  window.localStorage.clear()
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  window.history.replaceState({}, '', '/flow/new?fresh=1')
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Bridges unavailable'))
  let complete!: (result: RunCodexNodeResult) => void
  vi.mocked(runCodexNode).mockImplementation(() => new Promise(resolve => { complete = resolve }))
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  let mounted = true
  const unmount = async () => {
    if (!mounted) return
    mounted = false
    await act(async () => root.unmount())
    container.remove()
  }
  cleanups.push(unmount)
  await act(async () => root.render(<StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>))
  const click = async (name: string) => {
    const button = [...container.querySelectorAll('button')].find(item => item.textContent?.trim() === name || item.getAttribute('aria-label') === name || item.querySelector('.flow-sidebar__file-menu-title')?.textContent === name || item.querySelector('span')?.textContent === name)!
    expect(button, name).toBeTruthy()
    await act(async () => button.click())
  }
  await click('添加 CodexNode')
  const run = () => container.querySelector<HTMLButtonElement>('.codex-node__run')!
  return { container, click, run, unmount, finish: async (result: RunCodexNodeResult) => { await act(async () => complete(result)) } }
}

it.each([
  { ok: true, outputText: 'late text' },
  { ok: false, error: 'late failure' },
])('does not change the new project revision after an editor unmount (ok=$ok)', async result => {
  const ui = await mountEditor()
  await act(async () => ui.run().click())
  await ui.unmount()
  Object.assign(projectSaveSession, { projectId: 'new-project', generation: projectSaveSession.generation + 1, revision: 40 })
  await ui.finish(result)
  expect(projectSaveSession.revision).toBe(40)
})

it('does not create orphan output or mark dirty when the source node was deleted while running', async () => {
  const ui = await mountEditor()
  await act(async () => ui.run().click())
  await ui.click('展开工具栏')
  await ui.click('删除选中')
  expect(ui.container.querySelectorAll('.react-flow__node')).toHaveLength(0)
  const revision = projectSaveSession.revision
  await ui.finish({ ok: true, outputText: 'orphan output' })
  expect(ui.container.querySelectorAll('.react-flow__node')).toHaveLength(0)
  expect(projectSaveSession.revision).toBe(revision)
  await ui.click('撤销')
  expect(ui.run().disabled).toBe(false)
})

it('submits one external request for repeated clicks before the running state renders', async () => {
  const ui = await mountEditor()
  await act(async () => { ui.run().click(); ui.run().click() })
  expect(runCodexNode).toHaveBeenCalledTimes(1)
  await ui.finish({ ok: true, outputText: 'one output' })
  expect(ui.container.querySelectorAll('.react-flow__node')).toHaveLength(2)
})

it('keeps an active execution running when another node is inserted', async () => {
  const ui = await mountEditor()
  await act(async () => ui.run().click())
  await ui.click('添加文字节点')
  expect(ui.run().disabled).toBe(true)
  expect(ui.container.querySelector('.codex-node__meta')?.textContent).toContain('running')
  await ui.finish({ ok: true, outputText: 'active output' })
  expect(ui.container.querySelectorAll('.react-flow__node')).toHaveLength(3)
  expect(runCodexNode).toHaveBeenCalledTimes(1)
})

it.each([
  { ok: true, outputText: 'old board output' },
  { ok: false, error: 'old board failure' },
])('discards old board completion after the actual new-board flow (ok=$ok)', async result => {
  const ui = await mountEditor()
  await act(async () => ui.run().click())
  await ui.click('新建')
  await ui.click('新建白板')
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 150)) })
  expect(ui.container.querySelectorAll('.flow-sidebar__item')).toHaveLength(2)
  expect(ui.container.querySelector('.codex-node')).toBeNull()
  // New boards keep their existing default frame; only generated output must be absent.
  const nodeIds = [...ui.container.querySelectorAll('.react-flow__node')].map(node => node.getAttribute('data-id'))
  const revision = projectSaveSession.revision
  await ui.finish(result)
  expect([...ui.container.querySelectorAll('.react-flow__node')].map(node => node.getAttribute('data-id'))).toEqual(nodeIds)
  expect(ui.container.textContent).not.toContain('old board output')
  expect(ui.container.textContent).not.toContain('old board failure')
  expect(projectSaveSession.revision).toBe(revision)
  const oldBoard = ui.container.querySelector<HTMLButtonElement>('.flow-sidebar__item:not(.flow-sidebar__item--active) .flow-sidebar__open')!
  await act(async () => oldBoard.click())
  expect(ui.run().disabled).toBe(false)
  await act(async () => ui.run().click())
  expect(runCodexNode).toHaveBeenCalledTimes(2)
  await ui.finish({ ok: true, outputText: 'explicit retry output' })
  expect(ui.container.textContent).toContain('explicit retry output')
})

it('retains generated text, connections and source status through undo, redo and a real directory save/reload', async () => {
  const ui = await mountEditor()
  const temp = await createRealE2eDirectory()
  cleanups.push(temp.cleanup)
  vi.stubGlobal('showDirectoryPicker', vi.fn(async () => Object.assign(temp.handle, {
    queryPermission: vi.fn(async () => 'granted'), requestPermission: vi.fn(async () => 'granted'),
  })))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  await act(async () => ui.run().click())
  await ui.finish({ ok: true, outputText: '已生成的内容' })
  expect(ui.container.querySelectorAll('.react-flow__node')).toHaveLength(2)
  expect(ui.container.querySelector('.codex-node__meta')?.textContent).toContain('succeeded')
  await ui.click('展开工具栏')
  await ui.click('撤销')
  expect(ui.container.querySelectorAll('.react-flow__node')).toHaveLength(1)
  expect(ui.container.querySelector('.codex-node__meta')?.textContent).toContain('idle')
  await ui.click('重做')
  expect(ui.container.querySelectorAll('.react-flow__node')).toHaveLength(2)
  expect(ui.container.textContent).toContain('已生成的内容')
  await ui.click('文件系统'); await ui.click('保存项目'); await ui.click('项目另存为')
  for (let n = 0; n < 150 && !ui.container.querySelector('.flow-save-feedback--manual'); n++) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  }
  expect(ui.container.querySelector('.flow-save-feedback--manual'), ui.container.textContent).toBeTruthy()
  const saved = await loadProjectFromDirectory(temp.handle)
  const document = saved.snapshot.boards[0].document
  const source = document.nodes.find(node => node.type === 'codexNode')!
  const output = document.nodes.find(node => node.type === 'editableText')!
  expect(source.data).toMatchObject({ status: 'succeeded', lastOutputNodeIds: [output.id] })
  expect(output.data).toMatchObject({ contentHtml: '<div>已生成的内容</div>' })
  expect(document.edges).toEqual([expect.objectContaining({ source: source.id, target: output.id })])
  expect(runCodexNode).toHaveBeenCalledTimes(1)
}, 10_000)
