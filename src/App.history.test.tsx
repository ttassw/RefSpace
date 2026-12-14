import { act, type ComponentProps } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { createRealE2eDirectory } from './test/nodeFileSystemAccess'
import { loadProjectFromDirectory } from './lib/projectDirectoryStorage'
import { webRuntimeKernel } from './runtime/webRuntimeKernel'
import type { StoredImageAssetRecord } from './lib/imageAssetStorage'
import type { DiagramDocument } from './lib/diagramDocument'
import { parseBoardFileContent, serializeBoardDocumentFile } from './lib/boardFileStorage'

const imageCache = vi.hoisted(() => new Map<string, StoredImageAssetRecord>())
const documentPanel = vi.hoisted(() => ({ current: null as null | {
  document: DiagramDocument
  onChange: (document: DiagramDocument, structural?: boolean, expected?: DiagramDocument) => boolean | void
} }))
// Replace the unavailable IndexedDB/image decoder only. Imports, history, board
// persistence and reading the project back from real temporary files remain real.
vi.mock('./lib/imageAssetStorage', async importOriginal => ({
  ...await importOriginal<typeof import('./lib/imageAssetStorage')>(),
  createImageAssetFromFile: async (file: File) => {
    const source = 'data:image/png;base64,YQ=='
    const asset: StoredImageAssetRecord = { id: `history-${file.name}`, schemaVersion: 7,
      mimeType: 'image/png', naturalWidth: 600, naturalHeight: 400, createdAt: 'now', updatedAt: 'now',
      variants: { thumb: source, medium: source, full: source } }
    imageCache.set(asset.id, asset)
    return asset
  },
  getImageAssets: async (ids: string[]) => Object.fromEntries(ids.flatMap(id => imageCache.has(id) ? [[id, imageCache.get(id)!]] : [])),
  exportImageAssetBundle: async (ids: string[]) => ids.flatMap(id => imageCache.has(id) ? [imageCache.get(id)!] : []),
  importImageAssetBundle: async (records: StoredImageAssetRecord[]) => {
    for (const record of records) imageCache.set(record.id, record)
    return records
  },
}))
vi.mock('./components/DiagramDocumentPanel', async importOriginal => {
  const actual = await importOriginal<typeof import('./components/DiagramDocumentPanel')>()
  const { createElement } = await import('react')
  return { ...actual, DiagramDocumentPanel: (props: ComponentProps<typeof actual.DiagramDocumentPanel>) => {
    documentPanel.current = { document: props.document, onChange: props.onChange }
    return createElement(actual.DiagramDocumentPanel, props)
  } }
})

const mounted: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of mounted.splice(0)) await cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  imageCache.clear()
  documentPanel.current = null
  window.localStorage.clear()
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  window.history.replaceState({}, '', '/')
})

async function mountEditor() {
  window.localStorage.clear()
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  window.history.replaceState({}, '', '/flow/new?fresh=1')
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Bridges unavailable'))
  const container = document.createElement('div'); document.body.append(container)
  const root = createRoot(container)
  mounted.push(async () => { await act(async () => root.unmount()); container.remove() })
  await act(async () => root.render(<BrowserRouter><App /></BrowserRouter>))
  const button = (name: string) => [...container.querySelectorAll('button')].find(item => item.textContent?.trim() === name || item.getAttribute('aria-label') === name || item.querySelector('.flow-sidebar__file-menu-title')?.textContent === name || item.querySelector('span')?.textContent === name)!
  const click = async (name: string) => { expect(button(name), name).toBeTruthy(); await act(async () => button(name).click()) }
  const type = async (input: HTMLInputElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  await click('展开工具栏')
  return { container, button, click, type }
}

it('does not create undo history from focusing and leaving an unchanged title', async () => {
  const ui = await mountEditor()
  const title = ui.container.querySelector<HTMLInputElement>('.flow-title-input')!
  await act(async () => { title.focus(); title.blur() })
  expect(ui.button('撤销').disabled).toBe(true)
})

it('merges continuous title typing but starts a new undo step after a pause and keeps redo after a no-op focus', async () => {
  const ui = await mountEditor()
  const title = ui.container.querySelector<HTMLInputElement>('.flow-title-input')!
  const original = title.value
  let now = 10000
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  await act(async () => title.focus())
  for (const value of ['A', 'AB', 'ABC']) { await ui.type(title, value); now += 100 }
  now += 1500
  await ui.type(title, 'ABCD')
  await ui.click('撤销'); expect(title.value).toBe('ABC')
  await ui.click('撤销'); expect(title.value).toBe(original)
  await act(async () => { title.blur(); title.focus(); title.blur() })
  expect(ui.button('重做').disabled).toBe(false)
  await ui.click('重做'); expect(title.value).toBe('ABC')
  await ui.click('重做'); expect(title.value).toBe('ABCD')
  await ui.click('撤销')
  await ui.type(title, 'Branch')
  expect(ui.button('重做').disabled).toBe(true)
})

it('keeps text edit deltas separate from node insertion and restores prompt blocks together with content', async () => {
  const ui = await mountEditor()
  await ui.click('添加文字节点')
  const node = ui.container.querySelector('.react-flow__node')!
  const preview = node.querySelector<HTMLElement>('.editable-node__content--preview')!
  const original = preview.innerHTML
  await act(async () => preview.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
  const content = node.querySelector<HTMLElement>('.editable-node__content--editing')!
  expect(content).toBeTruthy()
  let now = 10000
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  for (const value of ['<p>A</p>', '<p>AB</p>']) {
    await act(async () => { content.innerHTML = value; content.dispatchEvent(new Event('input', { bubbles: true })) }); now += 100
  }
  await act(async () => content.blur())
  await ui.click('添加文字节点')
  expect(ui.container.querySelectorAll('.react-flow__node')).toHaveLength(2)
  await ui.click('撤销')
  expect(ui.container.querySelectorAll('.react-flow__node')).toHaveLength(1)
  await ui.click('撤销')
  expect(ui.container.querySelector('.editable-node__content')?.innerHTML).toBe(original)
  await ui.click('重做')
  expect(ui.container.querySelector('.editable-node__content')?.innerHTML).toBe('<p>AB</p>')
})

it('keeps a long Chinese title composition atomic and separates the next ordinary edit', async () => {
  const ui = await mountEditor()
  const title = ui.container.querySelector<HTMLInputElement>('.flow-title-input')!
  const original = title.value
  let now = 10000
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  await act(async () => { title.focus(); title.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })) })
  await ui.type(title, 'n')
  now += 3000
  await ui.type(title, '你好')
  await act(async () => title.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '你好' })))
  await ui.type(title, '你好！')
  await ui.click('撤销'); expect(title.value).toBe('你好')
  await ui.click('撤销'); expect(title.value).toBe(original)
  await ui.click('重做'); expect(title.value).toBe('你好')
})

it('writes the undone text to a real project directory and reloads the correlated prompt blocks', async () => {
  const ui = await mountEditor()
  const temp = await createRealE2eDirectory()
  mounted.push(temp.cleanup)
  vi.stubGlobal('showDirectoryPicker', vi.fn(async () => Object.assign(temp.handle, { queryPermission: vi.fn(async () => 'granted'), requestPermission: vi.fn(async () => 'granted') })))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  await ui.click('添加文字节点')
  const preview = ui.container.querySelector<HTMLElement>('.editable-node__content--preview')!
  const original = preview.innerHTML
  await act(async () => preview.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
  const content = ui.container.querySelector<HTMLElement>('.editable-node__content--editing')!
  await act(async () => { content.innerHTML = '<p>保存测试</p>'; content.dispatchEvent(new Event('input', { bubbles: true })); content.blur() })
  await ui.click('撤销')
  expect(ui.container.querySelector('.editable-node__content')?.innerHTML).toBe(original)
  await ui.click('文件系统'); await ui.click('保存项目'); await ui.click('项目另存为')
  for (let n = 0; n < 150 && !ui.container.querySelector('.flow-save-feedback--manual'); n++) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  }
  expect(ui.container.querySelector('.flow-save-feedback--manual'), ui.container.textContent).toBeTruthy()
  const saved = await loadProjectFromDirectory(temp.handle)
  const node = saved.snapshot.boards[0].document.nodes[0]
  expect(node.data).toMatchObject({ contentHtml: original, promptBlocks: [{ contentHtml: original }] })
})

it('keeps adding a text block separate from subsequent typing and restores its structure', async () => {
  const ui = await mountEditor()
  await ui.click('添加文字节点')
  const original = ui.container.querySelector('.editable-node__content')!.innerHTML
  const add = ui.button('+ 段落')
  await act(async () => add.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
  expect(ui.container.querySelectorAll('.editable-node__block')).toHaveLength(2)
  await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)) })
  const content = ui.container.querySelector<HTMLElement>('.editable-node__content--editing')!
  expect(content).toBeTruthy()
  await act(async () => { content.innerHTML = '<p>第二段</p>'; content.dispatchEvent(new Event('input', { bubbles: true })); content.blur() })
  await ui.click('撤销')
  expect(ui.container.querySelectorAll('.editable-node__block')).toHaveLength(2)
  expect(ui.container.textContent).not.toContain('第二段')
  await ui.click('撤销')
  expect(ui.container.querySelectorAll('.editable-node__block')).toHaveLength(1)
  expect(ui.container.querySelector('.editable-node__content')!.innerHTML).toBe(original)
  await ui.click('重做'); await ui.click('重做')
  expect(ui.container.querySelectorAll('.editable-node__block')).toHaveLength(2)
  expect(ui.container.textContent).toContain('第二段')
})

it('keeps document typing and image sizes independently undoable and reopens saved image layouts', async () => {
  const ui = await mountEditor()
  // jsdom lacks native dialog lifecycle; document/history callbacks remain real.
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value() { this.setAttribute('open', '') } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value() { this.removeAttribute('open') } })
  await ui.click('添加流程架构图框')
  const nodeCount = ui.container.querySelectorAll('.react-flow__node').length
  const edgeCount = ui.container.querySelectorAll('.react-flow__edge').length
  const open = () => [...ui.container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.getAttribute('aria-label')?.startsWith('展开') && button.getAttribute('aria-label')?.endsWith('文档'))!
  await act(async () => open().click())
  const body = ui.container.querySelector<HTMLElement>('[aria-label="文档正文"]')!
  const original = body.innerHTML
  await act(async () => { body.innerHTML = '<p>流程说明</p>'; body.dispatchEvent(new Event('input', { bubbles: true })) })
  await ui.click('关闭节点文档')
  await ui.click('撤销')
  expect(ui.container.querySelectorAll('.react-flow__node')).toHaveLength(nodeCount)
  expect(ui.container.querySelectorAll('.react-flow__edge')).toHaveLength(edgeCount)
  await act(async () => open().click())
  expect(ui.container.querySelector('[aria-label="文档正文"]')?.innerHTML).toBe(original)
  await ui.click('关闭节点文档')
  await ui.click('重做')
  await act(async () => open().click())
  expect(ui.container.querySelector('[aria-label="文档正文"]')?.innerHTML).toContain('流程说明')
  const importImage = async (name: string) => {
    const fileInput = ui.container.querySelector<HTMLInputElement>('.diagram-document input[type="file"]')!
    Object.defineProperty(fileInput, 'files', { configurable: true, value: [new File(['fixture'], name, { type: 'image/png' })] })
    await act(async () => fileInput.dispatchEvent(new Event('change', { bubbles: true })))
  }
  await importImage('reference-a.png')
  const trailingId = documentPanel.current!.document.blocks.at(-1)!.id
  expect(documentPanel.current!.document.blocks.filter(block => block.type === 'image')).toMatchObject([{ widthPreset: 'half' }])
  // A normal contenteditable round-trip turns the cursor placeholder into a
  // br paragraph. The next import must still join the same image run.
  await act(async () => ui.container.querySelector<HTMLElement>('[aria-label="文档正文"]')!
    .dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' })))
  expect(documentPanel.current!.document.blocks.at(-1)).toMatchObject({ id: trailingId, type: 'text', html: '<p><br></p>' })
  await importImage('reference-b.png')
  const baseline = structuredClone(documentPanel.current!.document)
  expect(baseline.blocks.map(block => block.type)).toEqual(['text', 'image', 'image', 'text'])
  expect(baseline.blocks.at(-1)!.id).toBe(trailingId)
  expect(baseline.blocks.filter(block => block.type === 'image')).toMatchObject([{ widthPreset: 'half' }, { widthPreset: 'half' }])

  await act(async () => ui.container.querySelector<HTMLElement>('[aria-label="文档正文"]')!.blur())
  const firstImageId = baseline.blocks.find(block => block.type === 'image')!.id
  const resized: DiagramDocument = { blocks: baseline.blocks.map(block => block.id === firstImageId && block.type === 'image'
    ? { ...block, widthPreset: 'quarter' } : block) }
  // Exercise the real owner callback used once by a completed resize gesture.
  // Pointer/visual snapping itself is covered by the panel's focused UI tests.
  await act(async () => { expect(documentPanel.current!.onChange(resized, true, baseline)).toBe(true) })
  await ui.click('关闭节点文档'); await ui.click('撤销')
  await act(async () => open().click())
  expect(documentPanel.current!.document.blocks.filter(block => block.type === 'image')).toMatchObject([{ widthPreset: 'half' }, { widthPreset: 'half' }])
  expect(ui.container.querySelectorAll('.react-flow__node')).toHaveLength(nodeCount)
  expect(ui.container.querySelectorAll('.react-flow__edge')).toHaveLength(edgeCount)
  await ui.click('关闭节点文档'); await ui.click('重做')
  await act(async () => open().click())
  expect(documentPanel.current!.document.blocks.filter(block => block.type === 'image')).toMatchObject([{ widthPreset: 'quarter' }, { widthPreset: 'half' }])
  await ui.click('关闭节点文档')

  const temp = await createRealE2eDirectory()
  mounted.push(temp.cleanup)
  vi.stubGlobal('showDirectoryPicker', vi.fn(async () => Object.assign(temp.handle, {
    queryPermission: vi.fn(async () => 'granted'), requestPermission: vi.fn(async () => 'granted'),
  })))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  await ui.click('文件系统'); await ui.click('保存项目'); await ui.click('项目另存为')
  for (let n = 0; n < 150 && !ui.container.querySelector('.flow-save-feedback--manual'); n++) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  }
  expect(ui.container.querySelector('.flow-save-feedback--manual')).toBeTruthy()
  const saved = await loadProjectFromDirectory(temp.handle)
  const savedBoard = saved.snapshot.boards.find(board => board.document.nodes.some(node => node.type === 'diagramNode'))!.document
  const portable = parseBoardFileContent('layout.board.json', serializeBoardDocumentFile(savedBoard))
  const savedNode = portable.nodes.find(node => node.type === 'diagramNode' && 'document' in node.data && node.data.document?.blocks.some(block => block.type === 'image'))!
  expect(savedNode.data).toMatchObject({ document: resized })
  expect(saved.imageAssets).toHaveLength(2)
})
