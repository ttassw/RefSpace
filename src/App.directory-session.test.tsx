import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import App from './App'
import { createProjectInParentDirectory } from './lib/browserProjectDirectorySafety'
import { getRecentProjectDirectoryHandle } from './lib/localFileHandleStorage'
import { getDefaultFlowDocument } from './lib/flowStorage'
import { loadProjectFromDirectory } from './lib/projectDirectoryStorage'
import { createRealE2eDirectory } from './test/nodeFileSystemAccess'

const pendingSave = vi.hoisted(() => ({ gate: null as Promise<void> | null, entered: false }))
vi.mock('./lib/projectPersistenceService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./lib/projectPersistenceService')>()
  return { ...actual, saveCurrentProject: async (...args: Parameters<typeof actual.saveCurrentProject>) => {
    if (pendingSave.gate) {
      const gate = pendingSave.gate
      pendingSave.gate = null; pendingSave.entered = true
      await gate
    }
    return actual.saveCurrentProject(...args)
  } }
})

vi.mock('./lib/localFileHandleStorage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./lib/localFileHandleStorage')>()
  return {
    ...actual,
    // A stale browser record must not block a directory just opened by the user.
    getRecentProjectDirectoryHandle: vi.fn(() => new Promise(() => {})),
    setRecentProjectDirectoryHandle: vi.fn(async () => ({ status: 'stored' })),
  }
})

it('opens a picked directory, switches to a new board and saves without restoring a stale browser handle', async () => {
  const temp = await createRealE2eDirectory()
  const container = document.createElement('div')
  const root = createRoot(container)
  document.body.appendChild(container)
  window.localStorage.clear()
  window.history.replaceState({}, '', '/flow/new')
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Bridges unavailable'))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.spyOn(window, 'prompt').mockReturnValue('Second board')
  let finishSave: (() => void) | undefined
  try {
    const created = await createProjectInParentDirectory({
      parentDirectoryHandle: temp.handle,
      projectName: 'shared-test',
      projectId: 'shared-test-project',
      initialDocument: { ...getDefaultFlowDocument('shared-board'), title: 'Shared board', nodes: [{ id: 'original-note', type: 'editableText', position: { x: 20, y: 30 }, data: { title: '保留原内容', contentHtml: '<p>旧白板内容应完整保留</p>' } }], edges: [] },
    })
    if (created.status !== 'success') throw new Error(created.status)
    const handle = Object.assign(created.directoryHandle, {
      queryPermission: vi.fn(async () => 'granted' as const),
      requestPermission: vi.fn(async () => 'granted' as const),
    })
    vi.stubGlobal('showDirectoryPicker', vi.fn(async () => handle))

    const click = async (label: string) => {
      const button = [...container.querySelectorAll('button')].find((item) =>
        item.getAttribute('aria-label') === label || item.textContent?.trim() === label || item.querySelector('span')?.textContent === label,
      )
      expect(button, `Missing button: ${label}`).toBeTruthy()
      expect(button!.disabled, `Disabled button: ${label}`).toBe(false)
      await act(async () => button!.click())
    }
    const waitUntil = async (predicate: () => boolean) => {
      for (let i = 0; i < 100; i += 1) {
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })
        if (predicate()) return
      }
      throw new Error(`UI did not settle: ${container.textContent?.slice(0, 1800)}`)
    }
    await act(async () => { root.render(<BrowserRouter><App /></BrowserRouter>) })
    await click('文件系统')
    const openButton = [...container.querySelectorAll('button')].find((button) =>
      button.querySelector('.flow-sidebar__file-menu-title')?.textContent === '选择项目目录',
    )
    expect(openButton).toBeTruthy()
    await act(async () => openButton!.click())
    await waitUntil(() => [...container.querySelectorAll('input')].some((input) => input.value === 'Shared board'))

    // Make the source board dirty so switching performs a real incremental write.
    await act(() => {
      const input = container.querySelector<HTMLInputElement>('.flow-title-input')!
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Shared board edited')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    pendingSave.entered = false
    pendingSave.gate = new Promise<void>((resolve) => { finishSave = resolve })
    await click('新建')
    await click('新建白板')
    await waitUntil(() => pendingSave.entered)
    // Actual persistence has captured the old board list, but the UI must wait
    // until its result is reconciled before inserting and navigating to a board.
    expect([...container.querySelectorAll('input')].some((input) => input.value === 'Shared board edited')).toBe(true)
    await act(async () => finishSave!())
    await waitUntil(() => [...container.querySelectorAll('input')].some((input) => input.value !== 'Shared board edited' && input.placeholder === '输入白板标题'))
    await click('文件系统')
    await click('保存项目')
    const save = [...container.querySelectorAll('button')].find((button) =>
      button.querySelector('.flow-sidebar__file-menu-title')?.textContent === '保存',
    )
    expect(save, [...container.querySelectorAll('.flow-sidebar__file-menu-title')].map((item) => item.textContent).join(', ')).toBeTruthy()
    expect(save!.disabled).toBe(false)
    await act(async () => save!.click())
    await waitUntil(() => container.querySelector('.flow-save-feedback--manual') !== null)
    const reopened = await loadProjectFromDirectory(handle)
    expect(reopened.snapshot.boards).toHaveLength(2)
    expect(reopened.snapshot.boards.find(board => board.document.id === 'shared-board')!.document.title).toBe('Shared board edited')
    expect(reopened.snapshot.boards.find(board => board.document.id === 'shared-board')!.document.nodes[0]).toMatchObject({
      id: 'original-note', position: { x: 20, y: 30 }, data: { title: '保留原内容', contentHtml: '<p>旧白板内容应完整保留</p>' },
    })

    const other = await createProjectInParentDirectory({
      parentDirectoryHandle: temp.handle,
      projectName: 'other-project',
      projectId: 'other-project-id',
      initialDocument: { ...getDefaultFlowDocument(reopened.snapshot.lastFlowId!), title: 'Other project board', nodes: [], edges: [] },
    })
    if (other.status !== 'success') throw new Error(other.status)
    const otherHandle = Object.assign(other.directoryHandle, {
      queryPermission: vi.fn(async () => 'granted' as const),
      requestPermission: vi.fn(async () => 'granted' as const),
    })
    vi.stubGlobal('showDirectoryPicker', vi.fn(async () => otherHandle))
    await click('文件系统')
    await click('打开项目')
    const chooseOther = [...container.querySelectorAll('button')].find((button) =>
      button.querySelector('.flow-sidebar__file-menu-title')?.textContent === '选择项目目录',
    )
    await act(async () => chooseOther!.click())
    await waitUntil(() => [...container.querySelectorAll('input')].some((input) => input.value === 'Other project board'))
    expect((await loadProjectFromDirectory(handle)).snapshot.boards).toHaveLength(2)
    expect(getRecentProjectDirectoryHandle).not.toHaveBeenCalled()
  } finally {
    finishSave?.(); pendingSave.gate = null
    await act(async () => root.unmount())
    container.remove()
    await temp.cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    window.localStorage.clear()
    window.history.replaceState({}, '', '/')
  }
}, 15_000)
