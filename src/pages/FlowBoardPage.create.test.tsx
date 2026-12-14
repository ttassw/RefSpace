import { act, useEffect, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FlowBoardPage } from './FlowBoardPage'
import { FlowEditor, buildBoardSummaryFromDocument } from './FlowEditor'
import type { FlowSidebar, LocalFileActionHandle } from './FlowSidebar'
import { getDefaultFlowDocument, writeCurrentFlowProjectSnapshot, type StoredFlowProjectSnapshot } from '../lib/flowStorage'
import { webRuntimeKernel } from '../runtime/webRuntimeKernel'

const actions = vi.hoisted(() => ({ flush: vi.fn(), save: vi.fn(), dirty: vi.fn() }))
let editor: ComponentProps<typeof FlowEditor>
vi.mock('./FlowEditor', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./FlowEditor')>()
  const noop = () => {}
  const handle: LocalFileActionHandle = {
    createBlankProject: noop, renameProject: noop, open: noop, exportBoard: noop, importBoard: noop,
    importVideo: noop, save: noop, saveIfLinked: actions.save, markDirty: noop,
    markProjectStructureDirty: actions.dirty, flushActiveBoardRuntime: actions.flush,
    saveAs: noop, chooseDirectory: noop, reauthorizeDirectory: noop, relinkDirectory: noop,
    chooseSaveLocation: noop, openRecentProject: noop,
  }
  return { ...actual, FlowEditor: (props: ComponentProps<typeof actual.FlowEditor>) => {
    editor = props
    const onFileActionHandleChange = props.onFileActionHandleChange
    useEffect(() => {
      onFileActionHandleChange?.(handle)
      return () => onFileActionHandleChange?.(null)
    }, [onFileActionHandleChange])
    return <div data-testid="active-board">{props.flowId}</div>
  } }
})
vi.mock('./FlowSidebar', () => ({ FlowSidebar: (props: ComponentProps<typeof FlowSidebar>) => <aside>
  <button onClick={() => { void props.onCreateBoard() }}>新建白板</button>
  <ul>{props.boardSummaries.map(board => <li key={board.id} data-board-id={board.id}>{board.title}</li>)}</ul>
</aside> }))
let root: Root
let host: HTMLDivElement
let snapshot: StoredFlowProjectSnapshot
function loadProject(next: StoredFlowProjectSnapshot) {
  webRuntimeKernel.dispatchRuntimeAction({ type: 'HYDRATE_RUNTIME', documents: next.boards.map(board => board.document), snapshot: next })
}
beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
  window.history.replaceState({}, '', '/flow?id=original-board')
  const document = { ...getDefaultFlowDocument('original-board'), nodes: [], edges: [] }
  snapshot = { id: 'creation-test', title: '测试项目', updatedAt: document.updatedAt, lastFlowId: document.id, folders: [], boards: [{ document, summary: buildBoardSummaryFromDocument(document) }] }
  window.localStorage.setItem('role-flow:project-info', JSON.stringify({ id: snapshot.id, title: snapshot.title }))
  writeCurrentFlowProjectSnapshot(snapshot)
  loadProject(snapshot)
  host = documentElement(); root = createRoot(host)
  actions.save.mockResolvedValue(undefined)
})
function documentElement() { const host = document.createElement('div'); document.body.append(host); return host }
afterEach(async () => {
  await act(() => root.unmount()); host.remove()
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  window.localStorage.clear(); window.history.replaceState({}, '', '/')
})
async function render(directory = true) {
  await act(async () => root.render(<BrowserRouter><FlowBoardPage /></BrowserRouter>))
  if (directory) await act(() => editor.onDirectoryRuntimeLoad!({
    boardRuntimeById: { 'original-board': { doc: snapshot.boards[0].document, dirty: true } },
    boardPathById: { 'original-board': 'boards/original.json' },
  }))
}
function create() { host.querySelector('button')!.click() }
function boards() { return Array.from(host.querySelectorAll('li')).map(item => item.dataset.boardId!) }
function delaySave() {
  let finish!: () => void
  actions.save.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
  return () => finish()
}

it('waits for the old snapshot to be applied before creating, so delayed save cannot remove the new board', async () => {
  const finish = delaySave()
  await render()
  const replace = editor.onProjectSnapshotReplace!
  await act(() => create())
  expect(actions.flush).toHaveBeenCalledWith('switch-board')
  expect(actions.save).toHaveBeenCalledTimes(1)
  await act(async () => { replace(snapshot); finish() })
  expect(boards()).toHaveLength(2)
  const newBoard = boards().find(id => id !== 'original-board')!
  expect(host.querySelector('[data-testid="active-board"]')!.textContent).toBe(newBoard)
  expect(editor.directoryRuntimeState!.boardRuntimeById[newBoard].dirty).toBe(true)
  expect(editor.directoryRuntimeState!.boardRuntimeById['original-board'].doc).toEqual(snapshot.boards[0].document)
  expect(editor.directoryRuntimeState!.boardPathById['original-board']).toBe('boards/original.json')
  expect(actions.dirty).toHaveBeenCalledTimes(1)
  expect(actions.save).toHaveBeenCalledTimes(1)
})

it('coalesces repeated clicks during saving into one new board', async () => {
  const finish = delaySave()
  await render()
  await act(() => { create(); create(); create() })
  expect(actions.save).toHaveBeenCalledTimes(1)
  await act(async () => finish())
  expect(boards()).toHaveLength(2)
})

it('does not add a board to a different project when a previous save finishes', async () => {
  const finish = delaySave()
  await render()
  await act(() => create())
  const document = { ...getDefaultFlowDocument('other-board'), nodes: [], edges: [] }
  const other: StoredFlowProjectSnapshot = { id: 'other-project', title: '另一项目', updatedAt: document.updatedAt, lastFlowId: document.id, folders: [], boards: [{ document, summary: buildBoardSummaryFromDocument(document) }] }
  await act(() => { loadProject(other); editor.onLegacyProjectLoad!(other) })
  await act(async () => finish())
  expect(boards()).toEqual(['other-board'])
  expect(editor.currentProjectInfo!.id).toBe('other-project')
  expect(actions.dirty).not.toHaveBeenCalled()
})

it('allows creation in an unlinked project without requiring a disk save', async () => {
  await render(false)
  await act(async () => create())
  expect(boards()).toHaveLength(2)
  expect(actions.dirty).toHaveBeenCalledTimes(1)
})


it('keeps the current board after an unexpected save error and allows retry', async () => {
  actions.save.mockRejectedValueOnce(new Error('save unavailable'))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  await render()
  await act(async () => create())
  expect(boards()).toEqual(['original-board'])
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('新建白板失败')
  await act(async () => create())
  expect(boards()).toHaveLength(2)
  expect(host.querySelector('[role="alert"]')).toBeNull()
})

it('does not create a board after the page closes during a save', async () => {
  const finish = delaySave()
  await render()
  await act(() => create())
  await act(() => root.unmount())
  await act(async () => finish())
  expect(actions.dirty).not.toHaveBeenCalled()
})


it('does not mistake initializing the browser cache for switching to another project', async () => {
  await render()
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  actions.flush.mockImplementationOnce(() => loadProject(snapshot))
  await act(async () => create())
  expect(boards()).toHaveLength(2)
})
