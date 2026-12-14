import { act, type ComponentProps } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import { getDefaultFlowDocument, writeCurrentFlowProjectSnapshot, type StoredFlowProjectSnapshot } from './lib/flowStorage'
import type { StoredImageAssetRecord } from './lib/imageAssetStorage'
import type { ImageAnnotations } from './lib/imageAnnotations'
import { webRuntimeKernel } from './runtime/webRuntimeKernel'
import type { OnNodesChange } from 'reactflow'

const events = vi.hoisted(() => ({ onNodesChange: null as OnNodesChange | null }))
vi.mock('reactflow', async importOriginal => {
  const actual = await importOriginal<typeof import('reactflow')>()
  const { createElement, forwardRef } = await import('react')
  const Flow = forwardRef<HTMLDivElement, ComponentProps<typeof actual.default>>((props, ref) => {
    events.onNodesChange = props.onNodesChange ?? null
    return createElement(actual.default, { ...props, ref })
  })
  Flow.displayName = 'ImagePreviewTestReactFlow'
  return { ...actual, default: Flow }
})

const asset: StoredImageAssetRecord = {
  id: 'preview-original', mimeType: 'image/png', naturalWidth: 2000, naturalHeight: 1200,
  createdAt: 'now', updatedAt: 'now', variants: { thumb: 'thumb.png', medium: 'medium.png', full: 'original.png' },
}
// jsdom has no IndexedDB or browser hit testing. Keep App/React Flow and the
// original-resolution read path real; replace only the cache and point hits.
vi.mock('./lib/imageAssetStorage', async importOriginal => ({
  ...await importOriginal<typeof import('./lib/imageAssetStorage')>(),
  getImageAssets: async () => ({ [asset.id]: asset }),
}))
vi.mock('./lib/localFileHandleStorage', async importOriginal => ({
  ...await importOriginal<typeof import('./lib/localFileHandleStorage')>(),
  getRecentProjectDirectoryHandle: async () => ({ status: 'missing' as const }),
}))

const cleanups: Array<() => Promise<void>> = []
const originalPointHits = Object.getOwnPropertyDescriptor(document, 'elementsFromPoint')
beforeEach(() => {
  events.onNodesChange = null
  window.localStorage.clear()
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Test bridges unavailable'))
})
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
  if (originalPointHits) Object.defineProperty(document, 'elementsFromPoint', originalPointHits)
  else Reflect.deleteProperty(document, 'elementsFromPoint')
  vi.restoreAllMocks(); vi.unstubAllGlobals(); window.localStorage.clear()
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  window.history.replaceState({}, '', '/')
})

async function mountEditor(readOnly = false, imageAnnotations?: ImageAnnotations) {
  const document = {
    ...getDefaultFlowDocument('image-preview-board'),
    title: '图片预览回归', viewport: { x: 0, y: 0, zoom: 1 },
    nodes: [
      { id: 'outer', type: 'groupFrame', position: { x: 0, y: 0 }, width: 800, height: 700,
        style: { width: 800, height: 700 }, data: { title: '外层组' } },
      { id: 'inner', type: 'groupFrame', parentNode: 'outer', position: { x: 20, y: 90 }, width: 600, height: 500,
        style: { width: 600, height: 500 }, data: { title: '图片参考组' } },
      { id: 'picture', type: 'imageNode', parentNode: 'inner', selected: true, position: { x: 30, y: 90 },
        data: { title: '参考原图', assetId: asset.id, naturalWidth: 2000, naturalHeight: 1200, overlayStrokes: [], imageAnnotations } },
      { id: 'text', type: 'editableText', parentNode: 'inner', selected: true, position: { x: 350, y: 90 },
        data: { title: '旁边的说明', contentHtml: '<p>测试说明</p>' } },
    ], edges: [],
  }
  const snapshot: StoredFlowProjectSnapshot = {
    id: 'image-preview-project', title: '独立预览测试', updatedAt: document.updatedAt, folders: [], lastFlowId: document.id,
    boards: [{ document, summary: { id: document.id, title: document.title, updatedAt: document.updatedAt,
      pinned: false, order: 0, nodeCount: document.nodes.length, edgeCount: 0, previewNodes: [] } }],
  }
  expect(writeCurrentFlowProjectSnapshot(snapshot)).toBe(true)
  window.history.replaceState({}, '', `/flow?id=image-preview-board${readOnly ? '&readonly=1' : ''}`)
  const container = window.document.createElement('div'); window.document.body.append(container)
  const root = createRoot(container)
  cleanups.push(async () => { await act(async () => root.unmount()); container.remove() })
  await act(async () => root.render(<BrowserRouter><App /></BrowserRouter>))
  const frame = container.querySelector<HTMLElement>('[data-id="picture"] .image-node__media-frame')!
  expect(frame).toBeTruthy()
  const canvas = container.querySelector<HTMLElement>('.flow-canvas')!
  // React Flow's selection rectangle is a sibling above the node layer. In
  // jsdom its measured geometry is absent, so provide just that event surface.
  const selection = window.document.createElement('div')
  selection.className = 'react-flow__nodesselection-rect'
  canvas.append(selection)
  return { container, canvas, frame, selection }
}
async function doubleClick(target: HTMLElement) {
  const event = new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: 180, clientY: 220 })
  await act(async () => target.dispatchEvent(event))
  return event
}
function pointHits(elements: Element[]) {
  Object.defineProperty(window.document, 'elementsFromPoint', { configurable: true, value: vi.fn(() => elements) })
}

it.each([false, true])('opens the full asset inside nested groups after source initialization (readOnly=%s)', async readOnly => {
  const ui = await mountEditor(readOnly)
  expect(ui.frame.isConnected).toBe(true)
  expect(ui.frame).toBe(ui.container.querySelector('[data-id="picture"] .image-node__media-frame'))
  await doubleClick(ui.frame)
  expect(ui.container.querySelector<HTMLImageElement>('.image-viewer-overlay__image')?.getAttribute('src')).toBe('original.png')
  const buttons = [...ui.container.querySelectorAll('.image-viewer-overlay button')]
  expect(buttons.some(button => button.textContent === '标注')).toBe(!readOnly)
})

it('keeps grouped annotation edits separate from canvas shortcuts and commits the border as one undoable change', async () => {
  const origin: ImageAnnotations = {
    borderColor: '#ffbf47',
    marks: [{ id: 'review', type: 'rectangle', x: 0.1, y: 0.2, width: 0.35, height: 0.3, color: '#ff505f' }],
  }
  const ui = await mountEditor(false, origin)
  const frame = () => ui.container.querySelector<HTMLElement>('[data-id="picture"] .image-node__media-frame')
  const button = (label: string) => [...ui.container.querySelectorAll<HTMLButtonElement>('.image-viewer-overlay button')]
    .find(item => item.textContent === label)!
  const click = async (label: string) => {
    expect(button(label)).toBeTruthy()
    await act(async () => button(label).click())
  }
  const loadPreview = async () => {
    await doubleClick(frame()!)
    const image = ui.container.querySelector<HTMLImageElement>('.image-viewer-overlay__image')!
    Object.defineProperties(image, { naturalWidth: { value: 2000 }, naturalHeight: { value: 1200 } })
    await act(async () => image.dispatchEvent(new Event('load')))
  }
  const setColor = async (value: string) => {
    const input = ui.container.querySelector<HTMLInputElement>('.image-viewer-overlay__annotation-color:last-of-type input')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(input.value).toBe(value)
  }
  await loadPreview()
  expect(button('复制标注图')).toBeTruthy()
  expect(button('矩形')).toBeUndefined()
  await click('标注')
  expect(button('矩形')).toBeTruthy()
  await setColor('#43d6a2')
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' })))
  expect(frame()).toBeTruthy()
  await act(async () => ui.container.querySelector<HTMLElement>('.image-viewer-overlay__stage')!.click())
  expect(button('完成')).toBeTruthy()
  await click('完成')
  await click('关闭')
  await loadPreview()
  await click('标注')
  expect(ui.container.querySelector<HTMLInputElement>('.image-viewer-overlay__annotation-color:last-of-type input')?.value).toBe('#43d6a2')
  await setColor('#5ca8ff')
  await click('取消')
  await click('关闭')
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true })))
  await loadPreview()
  await click('标注')
  expect(ui.container.querySelector<HTMLInputElement>('.image-viewer-overlay__annotation-color:last-of-type input')?.value).toBe(origin.borderColor)
})

it('pairs numbered notes with image positions and exposes the saved list only in the grouped image preview', async () => {
  const ui = await mountEditor()
  const find = <T extends Element>(selector: string) => {
    const element = ui.container.querySelector<T>(selector)
    expect(element, selector).toBeTruthy()
    return element!
  }
  const click = async (label: string) => {
    const button = [...ui.container.querySelectorAll<HTMLButtonElement>('.image-viewer-overlay button')]
      .find(item => item.textContent?.trim() === label)
    expect(button, label).toBeTruthy()
    await act(async () => button!.click())
  }
  const open = async () => {
    await doubleClick(find<HTMLElement>('[data-id="picture"] .image-node__media-frame'))
    const image = find<HTMLImageElement>('.image-viewer-overlay__image')
    Object.defineProperties(image, { naturalWidth: { value: 2000 }, naturalHeight: { value: 1200 } })
    await act(async () => image.dispatchEvent(new Event('load')))
  }
  const point = async (x: number, y: number, endX = x, endY = y) => {
    const surface = find<SVGRectElement>('.image-annotation-notes-layer__draw-surface')
    vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 240))
    await act(async () => {
      surface.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1,
        isPrimary: true, button: 0, clientX: x, clientY: y }))
      surface.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1,
        isPrimary: true, button: 0, clientX: endX, clientY: endY }))
    })
  }
  const write = async (number: number, text: string) => {
    const input = find<HTMLTextAreaElement>(`textarea[aria-label="第 ${number} 条说明"]`)
    expect(document.activeElement).toBe(input)
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, text)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }

  await open()
  expect(ui.container.querySelector('.image-viewer-overlay__note-panel')).toBeNull()
  await click('标注')
  await point(30, 40)
  await click('完成')
  expect(find('[role="alert"]').textContent).toContain('填写第 1 条说明')
  await write(1, '移除左上角图标')
  await point(160, 80, 250, 140)
  await write(2, '移到红框位置\n留 16 px 间距')
  await click('完成')
  await click('关闭')
  expect(ui.container.querySelector('.image-viewer-overlay__note-panel')).toBeNull()
  expect(find<HTMLElement>('[data-id="picture"] .image-node').style.borderColor).toBe('rgb(255, 191, 71)')
  await open()
  const badge = (number: number) => find<SVGElement>(`[aria-label="图中批注 ${number}"]`)
  await act(async () => badge(2).dispatchEvent(new MouseEvent('click', { bubbles: true })))
  expect(find('.image-viewer-overlay__note[data-selected="true"]').textContent).toContain('移到红框位置')
  await act(async () => find<HTMLButtonElement>('.image-viewer-overlay__note:first-child button').click())
  expect(badge(1).getAttribute('aria-pressed')).toBe('true')
  expect(badge(2).getAttribute('aria-pressed')).toBe('false')

  const previousClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  const writeText = vi.fn(async () => {})
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  try {
    await click('复制说明')
    expect(writeText).toHaveBeenCalledWith('1. 移除左上角图标\n2. 移到红框位置\n   留 16 px 间距')
  } finally {
    if (previousClipboard) Object.defineProperty(navigator, 'clipboard', previousClipboard)
    else Reflect.deleteProperty(navigator, 'clipboard')
  }
})

it('opens the full image through the multi-selection rectangle without changing the selection', async () => {
  const ui = await mountEditor()
  await act(async () => events.onNodesChange!([{ type: 'select', id: 'picture', selected: true }, { type: 'select', id: 'text', selected: true }]))
  const selectedBefore = [...ui.container.querySelectorAll('.react-flow__node.selected')].map(node => node.getAttribute('data-id'))
  expect(selectedBefore.sort()).toEqual(['picture', 'text'])
  pointHits([ui.selection, ui.frame, ui.frame.closest('.react-flow__node')!, ui.canvas])
  const event = await doubleClick(ui.selection)
  expect(ui.container.querySelector<HTMLImageElement>('.image-viewer-overlay__image')?.getAttribute('src')).toBe('original.png')
  expect(event.defaultPrevented).toBe(true)
  expect([...ui.container.querySelectorAll('.react-flow__node.selected')].map(node => node.getAttribute('data-id')).sort()).toEqual(selectedBefore)
})

it('does not open a hidden image behind another node or on a selection gap', async () => {
  const ui = await mountEditor()
  const text = ui.container.querySelector<HTMLElement>('[data-id="text"] .editable-node')!
  pointHits([ui.selection, text, ui.frame, ui.canvas])
  await doubleClick(ui.selection)
  expect(ui.container.querySelector('.image-viewer-overlay')).toBeNull()
  pointHits([ui.selection, ui.canvas])
  await doubleClick(ui.selection)
  expect(ui.container.querySelector('.image-viewer-overlay')).toBeNull()
})

it('keeps image title double-click editing separate from image preview', async () => {
  const ui = await mountEditor()
  const title = ui.container.querySelector<HTMLElement>('[data-id="picture"] .image-node__title')!
  pointHits([ui.selection, title, ui.frame, ui.canvas])
  await doubleClick(ui.selection)
  expect(ui.container.querySelector('.image-viewer-overlay')).toBeNull()
  await doubleClick(title)
  expect(ui.container.querySelector('[data-id="picture"] input.image-node__title')).toBeTruthy()
  expect(ui.container.querySelector('.image-viewer-overlay')).toBeNull()
})

it('keeps drawing mode from opening preview through either the image or selection rectangle', async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  const ui = await mountEditor()
  await act(async () => events.onNodesChange!([{ type: 'select', id: 'picture', selected: true }, { type: 'select', id: 'text', selected: false }]))
  const click = async (name: string) => {
    const button = [...ui.container.querySelectorAll('button')].find(button => button.textContent?.trim() === name || button.getAttribute('aria-label') === name)
    expect(button, name).toBeTruthy()
    await act(async () => button!.click())
  }
  await click('展开工具栏')
  await click('画笔 D')
  expect(ui.container.querySelector('.image-node--tool-active')).toBeTruthy()
  pointHits([ui.selection, ui.frame, ui.canvas])
  await doubleClick(ui.selection)
  await doubleClick(ui.frame)
  expect(ui.container.querySelector('.image-viewer-overlay')).toBeNull()
})
