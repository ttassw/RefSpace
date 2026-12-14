import { act, type ComponentProps } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Connection, Node, OnConnectStartParams, Viewport } from 'reactflow'
import App from './App'
import type { CanvasAgentOptions } from './hooks/useCanvasAgent'
import { getDefaultFlowDocument, writeCurrentFlowProjectSnapshot, type StoredFlowProjectSnapshot, type StoredNodeData } from './lib/flowStorage'
import { webRuntimeKernel } from './runtime/webRuntimeKernel'

const memory = vi.hoisted(() => ({
  options: null as CanvasAgentOptions | null,
  start: null as ((event: React.MouseEvent, params: OnConnectStartParams) => void) | null,
  connect: null as ((connection: Connection) => void) | null,
  end: null as ((event: MouseEvent | TouchEvent) => void) | null,
  viewport: { x: -600, y: -450, zoom: 1 } as Viewport,
}))
vi.mock('reactflow', async importOriginal => {
  const actual = await importOriginal<typeof import('reactflow')>()
  const { createElement, forwardRef, useMemo } = await import('react')
  const Flow = forwardRef<HTMLDivElement, ComponentProps<typeof actual.default>>((props, ref) => {
    memory.start = props.onConnectStart as typeof memory.start
    memory.connect = props.onConnect ?? null
    memory.end = props.onConnectEnd ?? null
    return createElement(actual.default, { ...props, ref })
  })
  Flow.displayName = 'ConnectionDropTestReactFlow'
  const transform = {
    getZoom: () => memory.viewport.zoom,
    screenToFlowPosition: ({ x, y }: { x: number; y: number }) => ({
      x: (x - memory.viewport.x) / memory.viewport.zoom,
      y: (y - memory.viewport.y) / memory.viewport.zoom,
    }),
  }
  return { ...actual, default: Flow, useReactFlow: () => {
    const flow = actual.useReactFlow()
    return useMemo(() => ({ ...flow, viewportInitialized: true, ...transform }), [flow])
  } }
})
vi.mock('./hooks/useCanvasAgent', async importOriginal => ({
  ...await importOriginal<typeof import('./hooks/useCanvasAgent')>(),
  useCanvasAgent: (options: CanvasAgentOptions) => {
    memory.options = options
    return { enabled: true, status: 'connected' as const, toggle: () => undefined }
  },
}))
vi.mock('./lib/localFileHandleStorage', async importOriginal => ({
  ...await importOriginal<typeof import('./lib/localFileHandleStorage')>(),
  getRecentProjectDirectoryHandle: async () => ({ status: 'missing' as const }),
}))
const cleanups: Array<() => Promise<void>> = []
const originalPointHit = Object.getOwnPropertyDescriptor(document, 'elementFromPoint')
beforeEach(() => {
  memory.options = null; memory.start = null; memory.connect = null; memory.end = null
  memory.viewport = { x: -600, y: -450, zoom: 1 }
  window.localStorage.clear(); webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Test bridges unavailable'))
})
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
  if (originalPointHit) Object.defineProperty(document, 'elementFromPoint', originalPointHit)
  else Reflect.deleteProperty(document, 'elementFromPoint')
  vi.restoreAllMocks(); window.localStorage.clear()
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  window.history.replaceState({}, '', '/')
})
const state = () => memory.options!.getState()

async function mountEditor(type: 'editableText' | 'diagramNode' = 'editableText', extraNodes: Array<Node<StoredNodeData>> = []) {
  const nodes: Array<Node<StoredNodeData>> = [
    { id: 'outer', type: 'groupFrame', position: { x: 500, y: 400 }, style: { width: 1000, height: 700 }, data: { title: '移动后的组' } },
    { id: 'inner', type: 'groupFrame', parentNode: 'outer', position: { x: 100, y: 120 }, style: { width: 800, height: 500 }, data: { title: '嵌套组' } },
    ...['source', 'target'].map((id, index): Node<StoredNodeData> => ({
      id, type, parentNode: 'inner', position: { x: 40 + index * 360, y: 100 },
      width: 190, height: 100, style: { width: 190, height: 100 },
      data: type === 'diagramNode' ? { title: id, kind: 'process' } : { title: id, contentHtml: '<p>节点正文</p>' },
    })),
    ...extraNodes,
  ]
  const documents = ['drop-a', 'drop-b'].map(id => ({ ...getDefaultFlowDocument(id), id, title: id,
    nodes: structuredClone(nodes), edges: [], viewport: { ...memory.viewport } }))
  const project: StoredFlowProjectSnapshot = { id: 'connection-drop-project', title: '连线误建回归', folders: [],
    updatedAt: documents[0].updatedAt, lastFlowId: documents[0].id,
    boards: documents.map((document, order) => ({ document, summary: { id: document.id, title: document.title,
      updatedAt: document.updatedAt, pinned: false, order, nodeCount: nodes.length, edgeCount: 0, previewNodes: [] } })) }
  expect(writeCurrentFlowProjectSnapshot(project)).toBe(true)
  window.history.replaceState({}, '', '/flow?id=drop-a')
  const container = document.createElement('div'); document.body.append(container)
  const root = createRoot(container)
  cleanups.push(async () => { await act(async () => root.unmount()); container.remove() })
  await act(async () => root.render(<BrowserRouter><App /></BrowserRouter>))
  expect(state().boardId).toBe('drop-a')
  const pane = container.querySelector<HTMLElement>('.react-flow__pane')!
  expect(pane).toBeTruthy()
  return { container, pane }
}
async function start() {
  await act(async () => memory.start!({} as React.MouseEvent, { nodeId: 'source', handleId: 'right-source', handleType: 'source' }))
}
async function end(target: Element, point = { x: 1080, y: 660 }) {
  const event = new MouseEvent('mouseup', { bubbles: true,
    clientX: point.x * memory.viewport.zoom + memory.viewport.x,
    clientY: point.y * memory.viewport.zoom + memory.viewport.y })
  Object.defineProperty(event, 'target', { value: target })
  await act(async () => memory.end!(event))
}
function assertSingleConnection() {
  expect(state().nodes).toHaveLength(4)
  expect(state().edges).toHaveLength(1)
  expect(state().edges[0]).toMatchObject({ source: 'source', target: 'target' })
}

it.each(['editableText', 'diagramNode'] as const)('connects %s bodies inside a moved nested group when release hits the pane', async type => {
  const ui = await mountEditor(type)
  await start(); await end(ui.pane)
  assertSingleConnection()
})

it('does not create or connect again after React Flow reports a snapped connection', async () => {
  const ui = await mountEditor('diagramNode')
  await start()
  await act(async () => memory.connect!({ source: 'source', sourceHandle: 'right-source', target: 'target', targetHandle: 'left-target' }))
  const version = state().version
  await end(ui.pane, { x: 1800, y: 1200 })
  assertSingleConnection()
  expect(state().version).toBe(version)
})

it('treats a repeated native connection as handled without dirtying the document or creating a node', async () => {
  const ui = await mountEditor()
  const connection = { source: 'source', sourceHandle: 'right-source', target: 'target', targetHandle: 'left-target' }
  await start(); await act(async () => memory.connect!(connection)); await end(ui.pane)
  const version = state().version
  await start(); await act(async () => memory.connect!(connection)); await end(ui.pane, { x: 1800, y: 1200 })
  assertSingleConnection()
  expect(state().version).toBe(version)
})

it('connects onto a diagram output using an existing input handle', async () => {
  const ui = await mountEditor('diagramNode')
  const sourceHandle = ui.container.querySelector('[data-id="target"] [data-handleid="right-source"]')!
  expect(sourceHandle).toBeTruthy()
  await start(); await end(sourceHandle, { x: 1190, y: 663 })
  assertSingleConnection()
  expect(['left-target', 'top-target']).toContain(state().edges[0].targetHandle)
})

it('does not create on the source node or on group controls', async () => {
  const ui = await mountEditor()
  const source = ui.container.querySelector('[data-id="source"] .editable-node')!
  const control = ui.container.querySelector('[data-id="inner"] .group-frame__collapse')!
  await start(); await end(source, { x: 700, y: 650 })
  await start(); await end(control, { x: 1800, y: 1200 })
  expect(state().nodes).toHaveLength(4)
  expect(state().edges).toHaveLength(0)
})

it('uses a screen-sized snap area when zoomed far out', async () => {
  const ui = await mountEditor('diagramNode')
  memory.viewport = { x: 0, y: 0, zoom: 0.12 }
  await start(); await end(ui.pane, { x: 1290, y: 660 })
  assertSingleConnection()
})

it.each(['editableText', 'diagramNode'] as const)('retains intentional blank-space creation for %s', async type => {
  const ui = await mountEditor(type)
  await start(); await end(ui.pane, { x: 1800, y: 1200 })
  expect(state().nodes).toHaveLength(5)
  expect(state().edges).toHaveLength(1)
  const created = state().nodes.find(node => !['outer', 'inner', 'source', 'target'].includes(node.id))!
  expect(created.type).toBe(type)
  expect(created.parentNode).toBe('inner')
  expect(state().edges[0].target).toBe(created.id)
})

it.each(['editableText', 'diagramNode'] as const)('uses the actual release hit for touch connections to %s', async type => {
  const ui = await mountEditor(type)
  const source = ui.container.querySelector('[data-id="source"] [data-handleid="right-source"]')!
  const target = ui.container.querySelector('[data-id="target"]')!
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: vi.fn(() => target) })
  await start()
  const event = new TouchEvent('touchend', { bubbles: true })
  Object.defineProperty(event, 'target', { value: source })
  Object.defineProperty(event, 'changedTouches', { value: [{ clientX: 480, clientY: 210 }] })
  await act(async () => memory.end!(event))
  assertSingleConnection()
})

it('keeps blank group-background creation and refuses drops outside the canvas', async () => {
  const ui = await mountEditor('diagramNode')
  const toolbar = ui.container.querySelector('[aria-label="添加文字节点"]')!
  await start(); await end(toolbar, { x: 1800, y: 1200 })
  expect(state().nodes).toHaveLength(4)
  const background = ui.container.querySelector('[data-id="inner"] .group-frame__drag-handle')!
  await start(); await end(background, { x: 1350, y: 950 })
  expect(state().nodes).toHaveLength(5)
  expect(state().edges).toHaveLength(1)
})

it('does not treat a collapsed group as blank editable space', async () => {
  const ui = await mountEditor('diagramNode', [{ id: 'folded', type: 'groupFrame', position: { x: 1200, y: 800 },
    style: { width: 200, height: 160 }, data: { title: '折叠参考组', collapsed: true } }])
  const background = ui.container.querySelector('[data-id="folded"] .group-frame__drag-handle')!
  expect(background).toBeTruthy()
  await start(); await end(background, { x: 1300, y: 900 })
  expect(state().nodes).toHaveLength(5)
  expect(state().edges).toHaveLength(0)
})

it('drops an old gesture after switching to a board with the same node IDs', async () => {
  const ui = await mountEditor()
  await start()
  const button = [...ui.container.querySelectorAll('button')].find(button => button.textContent?.trim() === 'drop-b')!
  expect(button).toBeTruthy(); await act(async () => button.click())
  expect(state().boardId).toBe('drop-b')
  await end(ui.container.querySelector('.react-flow__pane')!, { x: 1800, y: 1200 })
  expect(state().nodes).toHaveLength(4)
  expect(state().edges).toHaveLength(0)
})
