import { act, useEffect, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FlowBoardPage } from './FlowBoardPage'
import type { FlowEditor } from './FlowEditor'
import type { FlowSidebar, LocalFileActionHandle } from './FlowSidebar'
import { getDefaultFlowDocument, writeCurrentFlowProjectSnapshot, type StoredFlowProjectSnapshot } from '../lib/flowStorage'
import { reconcileSavedProjectWithRuntime } from '../lib/saveRuntimeReconciliation'
import { webRuntimeKernel } from '../runtime/webRuntimeKernel'

let editor: ComponentProps<typeof FlowEditor>
let sidebar: ComponentProps<typeof FlowSidebar>
const actions = vi.hoisted(() => ({ dirty: vi.fn() }))
vi.mock('./FlowEditor', async importOriginal => {
  const actual = await importOriginal<typeof import('./FlowEditor')>()
  const noop = () => {}
  const handle: LocalFileActionHandle = {
    createBlankProject: noop, renameProject: noop, open: noop, exportBoard: noop, importBoard: noop,
    importVideo: noop, save: noop, saveIfLinked: async () => {}, markDirty: noop,
    markProjectStructureDirty: actions.dirty, flushActiveBoardRuntime: noop,
    saveAs: noop, chooseDirectory: noop, reauthorizeDirectory: noop, relinkDirectory: noop,
    chooseSaveLocation: noop, openRecentProject: noop,
  }
  return { ...actual, FlowEditor: (props: ComponentProps<typeof actual.FlowEditor>) => {
    editor = props
    const register = props.onFileActionHandleChange
    useEffect(() => { register?.(handle); return () => register?.(null) }, [register])
    return <div data-testid="active-board">{props.flowId}</div>
  } }
})
vi.mock('./FlowSidebar', () => ({ FlowSidebar: (props: ComponentProps<typeof FlowSidebar>) => {
  sidebar = props
  return <aside>{props.boardSummaries.map(board => <span key={board.id}>{board.title}</span>)}</aside>
} }))
let host: HTMLDivElement
let root: Root
let snapshot: StoredFlowProjectSnapshot
beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  window.history.replaceState({}, '', '/flow?id=a')
  const documents = ['a', 'b'].map(id => ({ ...getDefaultFlowDocument(id), title: id, nodes: [], edges: [] }))
  snapshot = {
    id: 'structure-project', title: 'Structure', updatedAt: documents[0].updatedAt, lastFlowId: 'a',
    folders: [{ id: 'folder', name: '原文件夹', order: 0 }],
    boards: documents.map((document, order) => ({ document, summary: {
      id: document.id, title: document.title, updatedAt: document.updatedAt, order, pinned: false,
      nodeCount: 0, edgeCount: 0, previewNodes: [],
    } })),
  }
  localStorage.setItem('role-flow:project-info', JSON.stringify({ id: snapshot.id, title: snapshot.title }))
  writeCurrentFlowProjectSnapshot(snapshot)
  webRuntimeKernel.dispatchRuntimeAction({ type: 'HYDRATE_RUNTIME', documents, snapshot })
  webRuntimeKernel.dispatchRuntimeAction({ type: 'UPDATE_BOARD', document: documents[1] })
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
})
afterEach(async () => {
  await act(() => root.unmount()); host.remove()
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  localStorage.clear(); vi.restoreAllMocks(); window.history.replaceState({}, '', '/')
})
async function render() {
  await act(() => root.render(<BrowserRouter><FlowBoardPage /></BrowserRouter>))
  await act(() => editor.onDirectoryRuntimeLoad!({
    boardRuntimeById: Object.fromEntries(snapshot.boards.map(board => [board.document.id, { doc: board.document, dirty: true }])),
    boardPathById: Object.fromEntries(snapshot.boards.map(board => [board.document.id, `boards/${board.document.id}.json`])),
  }))
}

it('deletes a dirty inactive board from the live project and rejects its delayed save state', async () => {
  await render()
  const revisions = Object.fromEntries(Object.entries(webRuntimeKernel.getState().boardState).map(([id, state]) => [id, state.revision]))
  await act(() => sidebar.onDeleteBoard('b'))
  expect(webRuntimeKernel.getState().boardState.b).toBeUndefined()
  const current = editor.getCurrentProjectSnapshot!()
  expect(current.boards.map(board => board.document.id)).toEqual(['a'])
  const reconciled = reconcileSavedProjectWithRuntime({
    savedProject: snapshot, currentProject: current, savedBoardIds: ['a', 'b'],
    boardRevisionsAtSaveStart: revisions, currentBoardState: webRuntimeKernel.getState().boardState,
  })
  await act(() => editor.onProjectSnapshotReplace!(reconciled.project))
  expect(sidebar.boardSummaries.map(board => board.id)).toEqual(['a'])
  expect(actions.dirty).toHaveBeenCalled()
})

it('retains folder and board metadata changed after the save snapshot was captured', async () => {
  await render()
  const snapshotFromOriginalSaveCallback = editor.getCurrentProjectSnapshot!
  await act(() => sidebar.onRenameFolder('folder', '最新文件夹'))
  await act(() => sidebar.onMoveBoardToFolder('b', 'folder'))
  await act(() => sidebar.onToggleBoardPin('b'))
  const current = snapshotFromOriginalSaveCallback()
  const reconciled = reconcileSavedProjectWithRuntime({
    savedProject: snapshot, currentProject: current, savedBoardIds: ['a', 'b'],
    boardRevisionsAtSaveStart: {}, currentBoardState: webRuntimeKernel.getState().boardState,
  })
  await act(() => editor.onProjectSnapshotReplace!(reconciled.project))
  expect(sidebar.flowFolders[0].name).toBe('最新文件夹')
  expect(sidebar.boardSummaries.find(board => board.id === 'b')).toMatchObject({ folderId: 'folder', pinned: true })
})

it('publishes an empty latest structure when the final board is deleted', async () => {
  await render()
  await act(() => sidebar.onDeleteBoard('b'))
  await act(() => sidebar.onDeleteBoard('a'))
  expect(editor.flowId).toBeNull()
  expect(editor.getCurrentProjectSnapshot!()).toMatchObject({ boards: [], lastFlowId: undefined, folders: snapshot.folders })
  expect(webRuntimeKernel.getState().boardState).toEqual({})
})
