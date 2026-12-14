import { act, type ComponentProps } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Node, NodeChange, OnNodesChange, Viewport } from 'reactflow'
import App from './App'
import type { CanvasAgentOptions } from './hooks/useCanvasAgent'
import type { CollaborationHistoryEntry } from './lib/collaborationHistory'
import { getDefaultFlowDocument, writeCurrentFlowProjectSnapshot, type StoredFlowDocument, type StoredFlowProjectSnapshot, type StoredNodeData } from './lib/flowStorage'
import { webRuntimeKernel } from './runtime/webRuntimeKernel'

const memory = vi.hoisted(() => ({
  options: null as CanvasAgentOptions | null,
  flowStore: null as ReturnType<typeof import('reactflow').useStoreApi> | null,
  onNodesChange: null as OnNodesChange | null,
  onMoveStart: null as ((event: MouseEvent, viewport: Viewport) => void) | null,
  onMove: null as ((event: MouseEvent | TouchEvent | null, viewport: Viewport) => void) | null,
  onMoveEnd: null as ((event: MouseEvent | TouchEvent | null, viewport: Viewport) => void) | null,
  renderedNodeIds: [] as string[],
  history: [] as CollaborationHistoryEntry[],
}))
vi.mock('reactflow', async importOriginal => {
  const actual = await importOriginal<typeof import('reactflow')>()
  const { createElement, forwardRef } = await import('react')
  const CapturingFlow = forwardRef<HTMLDivElement, ComponentProps<typeof actual.default>>((props, ref) => {
    memory.flowStore = actual.useStoreApi()
    memory.onNodesChange = props.onNodesChange ?? null
    // React Flow's runtime sends null for programmatic transforms despite narrower public typings.
    memory.onMove = props.onMove as typeof memory.onMove
    memory.onMoveStart = props.onMoveStart as typeof memory.onMoveStart
    memory.onMoveEnd = props.onMoveEnd as typeof memory.onMoveEnd
    memory.renderedNodeIds = props.nodes?.map(node => node.id) ?? []
    return createElement(actual.default, { ...props, ref })
  })
  CapturingFlow.displayName = 'MeasurementTestReactFlow'
  return { ...actual, default: CapturingFlow }
})
vi.mock('./hooks/useCanvasAgent', async importOriginal => ({
  ...await importOriginal<typeof import('./hooks/useCanvasAgent')>(),
  useCanvasAgent: (options: CanvasAgentOptions) => {
    memory.options = options
    return { enabled: true, status: 'connected' as const, toggle: () => undefined }
  },
}))
vi.mock('./lib/collaborationHistory', async importOriginal => ({
  ...await importOriginal<typeof import('./lib/collaborationHistory')>(),
  collaborationHistoryStore: {
    listProject: async () => memory.history,
    append: async (entry: CollaborationHistoryEntry) => { memory.history.push(structuredClone(entry)) },
  },
}))
vi.mock('./lib/collaborationBackup', async importOriginal => ({
  ...await importOriginal<typeof import('./lib/collaborationBackup')>(), getCollaborationBackupDirectory: async () => null,
}))
vi.mock('./lib/localFileHandleStorage', async importOriginal => ({
  ...await importOriginal<typeof import('./lib/localFileHandleStorage')>(), getRecentProjectDirectoryHandle: async () => ({ status: 'missing' as const }),
}))

const mounted: Array<() => Promise<void>> = []
beforeEach(() => {
  memory.flowStore = null
  memory.options = null; memory.onNodesChange = null; memory.onMoveStart = null; memory.onMove = null; memory.onMoveEnd = null; memory.renderedNodeIds = []; memory.history = []
  window.localStorage.clear(); webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Test bridges unavailable'))
})
afterEach(async () => {
  for (const close of mounted.splice(0)) await close()
  vi.useRealTimers(); vi.restoreAllMocks(); window.localStorage.clear()
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  window.history.replaceState({}, '', '/')
})

function document(id: string, title: string): StoredFlowDocument {
  const nodes: Array<Node<StoredNodeData>> = [
    { id: 'frame', type: 'groupFrame', position: { x: 20, y: 20 }, style: { width: 520, height: 500 },
      data: { title: '尺寸测量分组', expandedWidth: 520, expandedHeight: 500 } },
    { id: 'body', type: 'editableText', parentNode: 'frame', position: { x: 40, y: 120 }, width: 300, height: 100,
      style: { width: 300 }, data: { title: '文字节点', contentHtml: `<p>${title}的正文</p>` } },
  ]
  return { ...getDefaultFlowDocument(id), id, title, nodes, edges: [], viewport: { x: 0, y: 0, zoom: 1 } }
}
function fixture(): StoredFlowProjectSnapshot {
  return { id: 'measurement-project', title: '真实测量集成验证', updatedAt: '2026-11-04T08:00:00.000Z', folders: [], lastFlowId: 'measure-a',
    boards: [document('measure-a', '首板'), document('measure-b', '次板')].map((document, order) => ({ document,
      summary: { id: document.id, title: document.title, updatedAt: document.updatedAt, pinned: false, order,
        nodeCount: document.nodes.length, edgeCount: 0, previewNodes: [] } })) }
}
const state = () => { expect(memory.options).not.toBeNull(); return memory.options!.getState() }
const node = (id: string) => state().nodes.find(node => node.id === id)!
async function mountEditor(snapshot = fixture()) {
  expect(writeCurrentFlowProjectSnapshot(snapshot)).toBe(true)
  window.history.replaceState({}, '', '/flow?id=measure-a')
  const container = window.document.createElement('div'); window.document.body.append(container)
  const root = createRoot(container)
  let closed = false
  const close = async () => { if (!closed) { closed = true; await act(async () => root.unmount()); container.remove() } }
  mounted.push(close)
  await act(async () => root.render(<BrowserRouter><App /></BrowserRouter>))
  expect(state().boardId).toBe('measure-a')
  // Let hydration/initial view work settle before controlling just the observer frames.
  await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)) })
  const click = async (name: string) => {
    const button = [...container.querySelectorAll<HTMLButtonElement>('button')].find(item => item.textContent?.trim() === name || item.getAttribute('aria-label') === name)!
    expect(button, name).toBeTruthy(); await act(async () => button.click())
  }
  return { container, close, click }
}
function observerFrames() {
  const pending = new Map<number, FrameRequestCallback>(); let id = 0
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => { const next = id++; pending.set(next, callback); return next })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(frame => { pending.delete(frame) })
  const run = async () => {
    const callbacks = [...pending.values()]; pending.clear()
    await act(async () => { callbacks.forEach(callback => callback(16)) })
  }
  return { pending, run }
}
async function emit(changes: NodeChange[]) {
  expect(memory.onNodesChange).not.toBeNull()
  await act(async () => memory.onNodesChange!(changes))
}
const measurement = (height: number): NodeChange => ({ type: 'dimensions', id: 'body', dimensions: { width: 300, height } })

it('applies the last passive measurement on a later frame and skips unchanged revision/history', async () => {
  const ui = await mountEditor(), frames = observerFrames()
  const originalGroup = structuredClone(node('frame')), originalVersion = state().version
  await emit([measurement(180)]); await emit([measurement(240)]); await emit([measurement(300)])
  expect(node('frame')).toEqual(originalGroup)
  expect(node('body').height).toBe(100)
  expect(state().version).toBe(originalVersion)
  await frames.run()
  expect(node('body').height).toBe(300)
  expect(node('frame').style?.height).toBe(436)
  expect(state().version).not.toBe(originalVersion)
  await ui.click('打开协作历史')
  expect(memory.history.length).toBeGreaterThan(0)
  const version = state().version, historyCount = memory.history.length
  await ui.click('关闭协作历史')
  await emit([measurement(300)]); await emit([measurement(300)]); await frames.run()
  expect(state().version).toBe(version)
  await ui.click('打开协作历史')
  expect(memory.history).toHaveLength(historyCount)
})

it('keeps explicit resize phases immediate and discards the stale passive measurement', async () => {
  await mountEditor(); const frames = observerFrames()
  await emit([measurement(900)])
  const staleFrame = [...frames.pending.values()][0]
  await emit([{ type: 'dimensions', id: 'body', dimensions: { width: 340, height: 220 }, resizing: true, updateStyle: true }])
  expect(node('body')).toMatchObject({ width: 340, height: 220, style: { width: 340, height: 220 } })
  expect(node('frame').style?.height).toBe(500)
  await emit([{ type: 'dimensions', id: 'body', dimensions: { width: 360, height: 260 }, resizing: false, updateStyle: true }])
  expect(node('body')).toMatchObject({ width: 360, height: 260, style: { width: 360, height: 260 } })
  expect(node('frame').style?.height).toBe(396)
  await act(async () => staleFrame(16)); await frames.run()
  expect(node('body').height).toBe(260)
  expect(node('frame').style?.height).toBe(396)
})

it('flushes measurements before board navigation and ignores a stale frame with reused node IDs', async () => {
  const ui = await mountEditor(), frames = observerFrames()
  await emit([measurement(900)])
  const staleFrame = [...frames.pending.values()][0]
  await ui.click('次板')
  expect(state().boardId).toBe('measure-b')
  expect(node('body').height).toBe(100)
  const source = webRuntimeKernel.getState().boardState['measure-a'].document
  expect(source.nodes.find(node => node.id === 'body')?.height).toBe(900)
  expect(source.nodes.find(node => node.id === 'frame')?.style?.height).toBe(1036)
  const currentVersion = state().version
  await act(async () => staleFrame(16)); await frames.run()
  expect(state().version).toBe(currentVersion)
  expect(node('body').height).toBe(100)
  expect(node('frame').style?.height).toBe(500)
})


async function programmaticMove(viewport: Viewport) {
  expect(memory.onMove).not.toBeNull()
  await act(async () => memory.onMove!(null, viewport))
}

function setCanvasSize() {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('flow-canvas') || this.classList.contains('react-flow') ? 1000 : 0
  })
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('flow-canvas') || this.classList.contains('react-flow') ? 600 : 0
  })
}

it('reuses the mounted nodes for a short pan and fills the new viewport during a long pan', async () => {
  setCanvasSize()
  const snapshot = fixture()
  const board = snapshot.boards[0]
  // At 1000px wide, x=1980 falls outside the idle and retain margins
  // (1650 and 1900), but inside the expanded 2000px interaction margin.
  for (const [id, x] of [['margin', 1980], ['distant', 5200]] as const) {
    board.document.nodes.push({ id, type: 'editableText', position: { x, y: 160 }, width: 300, height: 100,
      style: { width: 300 }, data: { title: id, contentHtml: '<p>步骤</p>' } })
  }
  board.summary.nodeCount = board.document.nodes.length
  await mountEditor(snapshot)
  const initialIds = [...memory.renderedNodeIds]
  expect(initialIds).toContain('body')
  expect(initialIds).not.toContain('margin')
  expect(initialIds).not.toContain('distant')

  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const origin = { x: 0, y: 0, zoom: 1 }
  const destination = { x: -4700, y: 0, zoom: 1 }
  const move = new MouseEvent('mousemove', { buttons: 4 })
  await act(async () => memory.onMoveStart!(new MouseEvent('mousedown', { button: 1 }), origin))
  expect(memory.renderedNodeIds).toEqual(initialIds)
  await act(async () => memory.onMove!(move, { ...origin, x: -48 }))
  expect(memory.renderedNodeIds).toEqual(initialIds)
  await act(async () => memory.onMove!(move, destination))
  expect(memory.renderedNodeIds).toContain('distant')
  expect(webRuntimeKernel.getState().boardState['measure-a'].document.viewport).toEqual(origin)
  await act(async () => memory.onMoveEnd!(new MouseEvent('mouseup', { button: 1 }), destination))
  await act(async () => { await vi.advanceTimersByTimeAsync(90) })
  expect(webRuntimeKernel.getState().boardState['measure-a'].document.viewport).toEqual(destination)
  expect(memory.renderedNodeIds).toContain('distant')
  expect(memory.renderedNodeIds).not.toContain('body')
})

it.each(['stationary', 'return to origin'])('restores full detail after a %s pan omits onMoveEnd', async gesture => {
  setCanvasSize()
  const ui = await mountEditor()
  const canvas = ui.container.querySelector<HTMLElement>('.flow-canvas')!
  const pane = canvas.querySelector<HTMLElement>('.react-flow__pane')!
  const view = pane.ownerDocument.defaultView!
  const store = memory.flowStore!
  const origin = { x: 0, y: 0, zoom: 1 }
  const runtimeViewport = () => webRuntimeKernel.getState().boardState['measure-a'].document.viewport
  const mouse = (type: string, x: number, y: number) => {
    const event = new MouseEvent(type, {
      bubbles: true, cancelable: true, button: 1, buttons: type === 'mouseup' ? 0 : 4, clientX: x, clientY: y,
    })
    // d3 listens on event.view. jsdom's constructor rejects the Vitest window proxy.
    Object.defineProperty(event, 'view', { value: view })
    return event
  }
  const dispatch = vi.spyOn(webRuntimeKernel, 'dispatchRuntimeAction')
  const viewportWrites = () => dispatch.mock.calls.filter(([action]) => action.type === 'UPDATE_BOARD_VIEWPORT')
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  await act(async () => {
    store.setState({ paneDragging: true })
    memory.onMoveStart!(mouse('mousedown', 100, 100), origin)
  })
  if (gesture === 'return to origin') {
    for (const offset of [75, 0]) {
      await act(async () => {
        store.setState({ transform: [offset, 0, 1] })
        memory.onMove!(mouse('mousemove', 100 + offset, 100), { ...origin, x: offset })
      })
    }
  }
  // React Flow clears this flag on mouseup but skips onMoveEnd for no net displacement.
  await act(async () => store.setState({ paneDragging: false }))
  await act(async () => { await vi.advanceTimersByTimeAsync(400) })
  expect(canvas.classList.contains('flow-canvas--interaction-simplified')).toBe(false)
  expect(runtimeViewport()).toEqual(origin)
  expect(viewportWrites()).toHaveLength(0)

  // A subsequent real middle drag must still settle and commit its final position once.
  await act(async () => { pane.dispatchEvent(mouse('mousedown', 100, 100)) })
  await act(async () => { view.dispatchEvent(mouse('mousemove', 148, 120)) })
  expect(canvas.classList.contains('flow-canvas--interaction-simplified')).toBe(true)
  await act(async () => { view.dispatchEvent(mouse('mouseup', 148, 120)) })
  await act(async () => { await vi.advanceTimersByTimeAsync(400) })
  expect(canvas.classList.contains('flow-canvas--interaction-simplified')).toBe(false)
  expect(runtimeViewport()).toEqual({ x: 48, y: 20, zoom: 1 })
  expect(viewportWrites()).toHaveLength(1)
})

it('settles programmatic onMove notifications without native start/end and updates final runtime/culling once', async () => {
  setCanvasSize()
  const snapshot = fixture()
  snapshot.boards[0].document.nodes.push({ id: 'far-step', type: 'editableText', position: { x: 7000, y: 1000 },
    style: { width: 300 }, width: 300, height: 100, data: { title: '远处步骤', contentHtml: '<p>全览应显示此节点</p>' } })
  snapshot.boards[0].summary.nodeCount += 1
  await mountEditor(snapshot)
  expect(memory.renderedNodeIds).not.toContain('far-step')
  const dispatch = vi.spyOn(webRuntimeKernel, 'dispatchRuntimeAction')
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const first = { x: -100, y: -50, zoom: 0.5 }, last = { x: -500, y: -100, zoom: 0.2 }
  await programmaticMove(first)
  await act(async () => { await vi.advanceTimersByTimeAsync(45) })
  await programmaticMove(last)
  expect(memory.renderedNodeIds).toContain('far-step')
  await act(async () => { await vi.advanceTimersByTimeAsync(89) })
  expect(webRuntimeKernel.getState().boardState['measure-a'].document.viewport).toEqual({ x: 0, y: 0, zoom: 1 })
  await act(async () => { await vi.advanceTimersByTimeAsync(1) })
  expect(webRuntimeKernel.getState().boardState['measure-a'].document.viewport).toEqual(last)
  expect(memory.renderedNodeIds).toContain('far-step')
  expect(dispatch.mock.calls.filter(([action]) => action.type === 'UPDATE_BOARD_VIEWPORT')).toHaveLength(1)
})

it('flushes the last programmatic viewport before navigation and cancels its old settle timer', async () => {
  const ui = await mountEditor()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const last = { x: -700, y: -200, zoom: 0.2 }
  await programmaticMove(last)
  await ui.click('次板')
  expect(state().boardId).toBe('measure-b')
  expect(webRuntimeKernel.getState().boardState['measure-a'].document.viewport).toEqual(last)
  const targetBefore = structuredClone(webRuntimeKernel.getState().boardState['measure-b'])
  await act(async () => { await vi.advanceTimersByTimeAsync(200) })
  expect(state().boardId).toBe('measure-b')
  expect(webRuntimeKernel.getState().boardState['measure-b']).toEqual(targetBefore)
  expect(webRuntimeKernel.getState().boardState['measure-b'].document.viewport).toEqual({ x: 0, y: 0, zoom: 1 })
})
