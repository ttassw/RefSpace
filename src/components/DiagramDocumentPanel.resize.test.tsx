import { act, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DiagramDocumentPanel } from './DiagramDocumentPanel'
import { diagramDocumentSignature } from '../lib/diagramDocumentConflict'
import type { DiagramDocument, DiagramImageWidthPreset } from '../lib/diagramDocument'
import type { StoredImageAssetRecord } from '../lib/imageAssetStorage'

type Props = ComponentProps<typeof DiagramDocumentPanel>
let host: HTMLDivElement
let root: Root
const dialogDescriptors = new Map<string, PropertyDescriptor | undefined>()
const pointerDescriptors = new Map<string, PropertyDescriptor | undefined>()

function fixture(): DiagramDocument {
  return { blocks: [
    { id: 'body', type: 'text', html: '<p>人工图片说明</p>' },
    { id: 'one', type: 'image', assetId: 'first', alt: '第一张参考', widthPreset: 'half' },
    { id: 'two', type: 'image', assetId: 'second', alt: '第二张参考', widthPreset: 'half' },
    { id: 'tail', type: 'text', html: '<p>图片后的正文</p>' },
  ] }
}

beforeEach(() => {
  for (const method of ['showModal', 'close']) {
    dialogDescriptors.set(method, Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, method))
    Object.defineProperty(HTMLDialogElement.prototype, method, { configurable: true,
      value: function (this: HTMLDialogElement) { this.open = method === 'showModal' } })
  }
  const captures = new WeakMap<HTMLElement, Set<number>>()
  const methods = {
    setPointerCapture(this: HTMLElement, id: number) {
      const ids = captures.get(this) ?? new Set<number>(); ids.add(id); captures.set(this, ids)
    },
    hasPointerCapture(this: HTMLElement, id: number) { return captures.get(this)?.has(id) ?? false },
    releasePointerCapture(this: HTMLElement, id: number) {
      captures.get(this)?.delete(id)
      this.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true, pointerId: id }))
    },
  }
  for (const [method, implementation] of Object.entries(methods)) {
    pointerDescriptors.set(method, Object.getOwnPropertyDescriptor(HTMLElement.prototype, method))
    Object.defineProperty(HTMLElement.prototype, method, { configurable: true, value: implementation })
  }
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.matches('[data-diagram-image-run]')) return new DOMRect(0, 0, 800, 400)
    if (this.matches('figure[data-diagram-image]')) {
      const widths = { full: 800, half: 394, third: (800 - 24) / 3, quarter: 191 }
      const preset = this.dataset.imageWidth as DiagramImageWidthPreset
      const preview = Number.parseFloat(this.style.getPropertyValue('--diagram-image-preview-width'))
      const width = Number.isFinite(preview) ? preview : widths[preset] ?? 800
      return new DOMRect(0, 0, width, width / 2)
    }
    return new DOMRect()
  })
  const computedStyle = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
    const result = computedStyle(element, pseudo)
    if (element.matches('[data-diagram-image-run]')) Object.defineProperty(result, 'columnGap', { configurable: true, value: '12px' })
    return result
  })
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
})

afterEach(async () => {
  await act(() => root.unmount()); host.remove()
  vi.restoreAllMocks()
  for (const [method, descriptor] of dialogDescriptors) {
    if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, method, descriptor)
    else Reflect.deleteProperty(HTMLDialogElement.prototype, method)
  }
  for (const [method, descriptor] of pointerDescriptors) {
    if (descriptor) Object.defineProperty(HTMLElement.prototype, method, descriptor)
    else Reflect.deleteProperty(HTMLElement.prototype, method)
  }
})

async function mount(overrides: Partial<Props> = {}) {
  let current: Props = {
    nodeId: 'node-one', title: '参考排版', document: fixture(), imageAssets: {}, readOnly: false,
    saveLabel: '有未保存更改', saveDetail: '', saving: false, onSave: vi.fn(), onTitleChange: vi.fn(),
    onChange: () => undefined, onImportImages: vi.fn(async () => undefined),
    onEditStart: vi.fn(), onEditEnd: vi.fn(), onClose: vi.fn(), ...overrides,
  }
  const onChange = vi.fn((next: DiagramDocument, _structural?: boolean, expected?: DiagramDocument) => {
    if (diagramDocumentSignature(expected) !== diagramDocumentSignature(current.document)) return false
    current = { ...current, document: next }
    root.render(<DiagramDocumentPanel {...current} />)
    return true
  })
  current = { ...current, onChange }
  const render = async (patch: Partial<Props> = {}) => {
    current = { ...current, ...patch }; await act(() => root.render(<DiagramDocumentPanel {...current} />))
  }
  await render()
  return { get current() { return current }, onChange, render }
}

function editor() { return host.querySelector<HTMLElement>('[role="textbox"]')! }
function figure(id = 'one') {
  const result = editor().querySelector<HTMLElement>(`figure[data-diagram-image="${id}"]`)
  expect(result, id).toBeTruthy()
  return result!
}
function handle(id = 'one') {
  const result = figure(id).querySelector<HTMLButtonElement>('[data-diagram-image-resize]')
  expect(result, `${id} resize handle`).toBeTruthy()
  return result!
}
async function click(label: string) {
  const button = [...host.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === label || button.getAttribute('aria-label') === label)
  expect(button, label).toBeTruthy()
  await act(() => button!.click())
}
async function select(id = 'one') { await act(() => figure(id).click()) }
async function pointer(target: HTMLElement, type: string, x = 394, y = 197, pointerId = 1) {
  await act(() => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true,
    button: 0, pointerId, clientX: x, clientY: y })))
}
async function startResize() {
  await select()
  const control = handle()
  await pointer(control, 'pointerdown')
  return control
}

describe('diagram document image resizing', () => {
  it.each([['full', '整行'], ['half', '½ 行'], ['third', '⅓ 行'], ['quarter', '¼ 行']] as const)(
    'applies the %s width only to the selected image and uses one structural edit', async (preset, label) => {
      const ui = await mount(), before = structuredClone(ui.current.document)
      await select()
      expect(host.querySelectorAll('.diagram-document__image-tools button')).toHaveLength(4)
      await click(`图片宽度：${label}`)
      expect(figure().dataset.imageWidth).toBe(preset)
      expect(figure('two').dataset.imageWidth).toBe('half')
      expect(ui.current.document.blocks[2]).toEqual(before.blocks[2])
      if (preset === 'half') expect(ui.onChange).not.toHaveBeenCalled()
      else {
        expect(ui.onChange).toHaveBeenCalledOnce()
        expect(ui.onChange.mock.calls[0][1]).toBe(true)
        expect(ui.onChange.mock.calls[0][2]).toEqual(before)
        expect(ui.current.document.blocks[1]).toEqual({ ...before.blocks[1], widthPreset: preset })
      }
    },
  )

  it('previews repeated pointer moves but commits only once on pointerup', async () => {
    const ui = await mount(), before = structuredClone(ui.current.document)
    const control = await startResize()
    expect(ui.onChange).not.toHaveBeenCalled()
    await pointer(control, 'pointermove', 194)
    expect(figure().dataset.imageWidth).toBe('quarter')
    expect(figure('two').dataset.imageWidth).toBe('half')
    expect(host.querySelector('.diagram-document__resize-hint')?.textContent).toContain('已吸附至¼ 行')
    await pointer(control, 'pointermove', 196)
    expect(ui.onChange).not.toHaveBeenCalled()
    expect(ui.current.document).toEqual(before)
    await pointer(control, 'pointerup', 196)
    expect(ui.onChange).toHaveBeenCalledOnce()
    expect(ui.onChange).toHaveBeenLastCalledWith({ blocks: before.blocks.map(block => block.id === 'one' ? { ...block, widthPreset: 'quarter' } : block) }, true, before)
    await pointer(control, 'pointerup', 196)
    expect(ui.onChange).toHaveBeenCalledOnce()
    expect(figure().style.getPropertyValue('--diagram-image-preview-width')).toBe('')
  })

  it('keeps the focused resize control connected when focus moves inside the editor and changes only that image with ArrowLeft', async () => {
    const ui = await mount(), before = structuredClone(ui.current.document)
    await select()
    const control = handle()
    editor().tabIndex = 0
    await act(() => editor().focus())
    expect(document.activeElement).toBe(editor())
    await act(() => control.focus())
    expect(control.isConnected).toBe(true)
    expect(document.activeElement).toBe(control)
    await act(() => control.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true })))
    expect(ui.onChange).toHaveBeenCalledOnce()
    expect(ui.current.document.blocks[1]).toEqual({ ...before.blocks[1], widthPreset: 'third' })
    expect(ui.current.document.blocks[2]).toEqual(before.blocks[2])
    expect(control.isConnected).toBe(true)
    expect(document.activeElement).toBe(control)
    await act(() => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true })))
    expect(ui.onChange).toHaveBeenCalledTimes(2)
    expect(ui.current.document.blocks[1]).toEqual({ ...before.blocks[1], widthPreset: 'quarter' })
    expect(ui.current.document.blocks[2]).toEqual(before.blocks[2])
    expect(control.isConnected).toBe(true)
    expect(document.activeElement).toBe(control)
  })

  it('joins adjacent image runs after deleting their separating paragraph without replacing figures or resize controls', async () => {
    const documentValue: DiagramDocument = { blocks: [
      { id: 'one', type: 'image', assetId: 'first', alt: '第一张', widthPreset: 'half' },
      { id: 'middle', type: 'text', html: '<p>中间说明</p>' },
      { id: 'two', type: 'image', assetId: 'second', alt: '第二张', widthPreset: 'quarter' },
    ] }
    const ui = await mount({ document: documentValue })
    expect(editor().querySelectorAll('[data-diagram-image-run]')).toHaveLength(2)
    const one = figure(), two = figure('two'), control = handle()
    await act(() => {
      editor().querySelector('p')!.remove()
      editor().dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }))
    })
    expect(ui.onChange).toHaveBeenCalledOnce()
    expect(ui.onChange.mock.calls[0][1]).toBe(false)
    expect(editor().querySelectorAll('[data-diagram-image-run]')).toHaveLength(1)
    expect([...editor().querySelectorAll<HTMLElement>('figure')].map(figure => figure.dataset.diagramImage)).toEqual(['one', 'two'])
    expect(figure()).toBe(one); expect(figure('two')).toBe(two); expect(handle()).toBe(control)
    expect(ui.current.document.blocks.map(block => block.id)).toEqual(['one', 'two'])
  })

  it('keeps separate image runs when the paragraph between them still contains text', async () => {
    const documentValue: DiagramDocument = { blocks: [
      { id: 'one', type: 'image', assetId: 'first', alt: '第一张', widthPreset: 'half' },
      { id: 'middle', type: 'text', html: '<p>中间说明</p>' },
      { id: 'two', type: 'image', assetId: 'second', alt: '第二张', widthPreset: 'quarter' },
    ] }
    const ui = await mount({ document: documentValue })
    await act(() => {
      editor().querySelector('p')!.textContent = '更新后的中间说明'
      editor().dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
    })
    expect(ui.onChange).toHaveBeenCalledOnce()
    expect(editor().querySelectorAll('[data-diagram-image-run]')).toHaveLength(2)
    expect(ui.current.document.blocks.map(block => block.id)).toEqual(['one', 'middle', 'two'])
    expect(ui.current.document.blocks[1]).toEqual({ id: 'middle', type: 'text', html: '<p>更新后的中间说明</p>' })
  })

  it.each(['pointercancel', 'Escape', 'lostpointercapture'])('restores the original size without a write after %s', async cancellation => {
    const ui = await mount(), before = structuredClone(ui.current.document)
    const control = await startResize()
    await pointer(control, 'pointermove', 194)
    expect(figure().dataset.imageWidth).toBe('quarter')
    if (cancellation === 'Escape') await act(() => control.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    else await pointer(control, cancellation, 194)
    expect(figure().dataset.imageWidth).toBe('half')
    expect(figure().style.getPropertyValue('--diagram-image-preview-width')).toBe('')
    expect(ui.onChange).not.toHaveBeenCalled()
    expect(ui.current.document).toEqual(before)
    expect(ui.current.onClose).not.toHaveBeenCalled()
    await pointer(control, 'pointerup', 194)
    expect(ui.onChange).not.toHaveBeenCalled()
  })

  it('does not let another pointer finish or modify the active resize', async () => {
    const ui = await mount()
    const control = await startResize()
    await pointer(control, 'pointermove', 194, 197, 2)
    await pointer(control, 'pointerup', 194, 197, 2)
    expect(figure().dataset.imageWidth).toBe('half')
    expect(ui.onChange).not.toHaveBeenCalled()
    await pointer(control, 'pointermove', 194)
    await pointer(control, 'pointerup', 194)
    expect(ui.onChange).toHaveBeenCalledOnce()
  })

  it('renders read-only widths without handles, tools or document writes', async () => {
    const ui = await mount({ readOnly: true }), before = structuredClone(ui.current.document)
    await select()
    expect(editor().querySelector('[data-diagram-image-resize]')).toBeNull()
    expect(host.querySelector('.diagram-document__image-tools')).toBeNull()
    expect(editor().getAttribute('contenteditable')).toBe('false')
    await act(() => {
      figure().dataset.imageWidth = 'quarter'
      editor().dispatchEvent(new InputEvent('input', { bubbles: true }))
    })
    expect(ui.onChange).not.toHaveBeenCalled()
    expect(ui.current.document).toEqual(before)
  })

  it('cancels a resize when another node opens, including reused image IDs', async () => {
    const ui = await mount()
    const oldControl = await startResize()
    await pointer(oldControl, 'pointermove', 194)
    const other: DiagramDocument = {
      blocks: fixture().blocks.map(block => block.id === 'one' ? { ...block, widthPreset: 'third' } : block),
    }
    await ui.render({ nodeId: 'node-two', document: other })
    expect(figure().dataset.imageWidth).toBe('third')
    expect(host.querySelector('.diagram-document__image-tools')).toBeNull()
    await pointer(oldControl, 'pointerup', 194)
    await pointer(handle(), 'pointerup', 194)
    expect(ui.onChange).not.toHaveBeenCalled()
    expect(ui.current.document).toEqual(other)
  })

  it('keeps the local resized draft when AI updates during the gesture and applies only with explicit current-version CAS', async () => {
    const ui = await mount(), original = structuredClone(ui.current.document)
    const control = await startResize()
    await pointer(control, 'pointermove', 194)
    const external: DiagramDocument = { blocks: original.blocks.map(block => block.id === 'body' && block.type === 'text'
      ? { ...block, html: '<p>AI 外部更新</p>' } : block) }
    await ui.render({ document: external })
    expect(editor().querySelector('p')?.textContent).toBe('人工图片说明')
    expect(figure().dataset.imageWidth).toBe('quarter')
    await pointer(control, 'pointerup', 194)
    expect(ui.onChange).not.toHaveBeenCalled()
    expect(ui.current.document).toEqual(external)
    expect(host.querySelector('.diagram-document__conflict')).toBeTruthy()
    await click('应用我的草稿')
    const expectedDraft: DiagramDocument = { blocks: original.blocks.map(block => block.id === 'one' ? { ...block, widthPreset: 'quarter' } : block) }
    expect(ui.onChange).toHaveBeenCalledOnce()
    expect(ui.onChange).toHaveBeenLastCalledWith(expectedDraft, true, external)
    expect(ui.current.document).toEqual(expectedDraft)
    expect(host.querySelector('.diagram-document__conflict')).toBeNull()
  })

  it('preserves the resize handle and selected width when image pixels arrive later', async () => {
    const ui = await mount()
    await select()
    const originalHandle = handle()
    const asset = { variants: { full: 'loaded-reference.png' } } as StoredImageAssetRecord
    await ui.render({ imageAssets: { first: asset } })
    expect(figure().querySelector('img')?.getAttribute('src')).toBe('loaded-reference.png')
    expect(figure().querySelector('.diagram-document__missing-image')).toBeNull()
    expect(handle()).toBe(originalHandle)
    expect(figure().classList.contains('diagram-document__image--selected')).toBe(true)
    expect(figure().dataset.imageWidth).toBe('half')
    expect(ui.onChange).not.toHaveBeenCalled()
  })

  it('retains acknowledged image width through rerender and closing/reopening the panel', async () => {
    const ui = await mount()
    await select(); await click('图片宽度：¼ 行')
    expect(ui.onChange).toHaveBeenCalledOnce()
    await ui.render({ title: '仅标题更新' })
    expect(figure().dataset.imageWidth).toBe('quarter')
    await act(() => root.unmount())
    root = createRoot(host)
    await ui.render()
    expect(figure().dataset.imageWidth).toBe('quarter')
    expect(figure().style.getPropertyValue('--diagram-image-columns')).toBe('4')
    expect(figure('two').dataset.imageWidth).toBe('half')
    expect(ui.onChange).toHaveBeenCalledOnce()
  })
})
