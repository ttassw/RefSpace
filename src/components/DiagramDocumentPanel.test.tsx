import { act, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DiagramDocument } from '../lib/diagramDocument'
import type { StoredImageAssetRecord } from '../lib/imageAssetStorage'
import { DiagramDocumentPanel } from './DiagramDocumentPanel'

type Props = ComponentProps<typeof DiagramDocumentPanel>
const body = (text: string): DiagramDocument => ({ blocks: [{ id: 'body', type: 'text', html: `<p>${text}</p>` }] })
let host: HTMLDivElement
let root: Root
const dialogDescriptors = new Map<string, PropertyDescriptor | undefined>()

beforeEach(() => {
  for (const method of ['showModal', 'close']) {
    dialogDescriptors.set(method, Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, method))
    Object.defineProperty(HTMLDialogElement.prototype, method, {
      configurable: true,
      value: function (this: HTMLDialogElement) { this.open = method === 'showModal' },
    })
  }
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
})
afterEach(async () => {
  await act(() => root.unmount()); host.remove()
  for (const [method, descriptor] of dialogDescriptors) {
    if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, method, descriptor)
    else Reflect.deleteProperty(HTMLDialogElement.prototype, method)
  }
})

function props(document = body('原正文')): Props {
  return {
    nodeId: 'node', title: '步骤', document, imageAssets: {}, readOnly: false,
    saveLabel: '有未保存更改', saveDetail: '', saving: false,
    onSave: vi.fn(), onTitleChange: vi.fn(), onChange: vi.fn(), onImportImages: vi.fn(),
    onEditStart: vi.fn(), onEditEnd: vi.fn(), onClose: vi.fn(),
  }
}
const editor = () => host.querySelector<HTMLElement>('[role="textbox"]')!
function focusEditor() { editor().tabIndex = 0; editor().focus() }
async function render(next: Props) { await act(() => root.render(<DiagramDocumentPanel {...next} />)) }
async function input(html: string) {
  await act(() => {
    editor().innerHTML = html
    editor().dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
  })
}
async function click(label: string) {
  const button = Array.from(host.querySelectorAll('button')).find(button => button.textContent === label)!
  expect(button).toBeTruthy()
  await act(() => button.click())
}

describe('diagram document collaboration', () => {
  it('preserves the focused local body and pauses writes when AI changes the same document', async () => {
    const initial = props()
    await render(initial); focusEditor()
    await render({ ...initial, document: body('AI 更新正文') })
    expect(editor().textContent).toBe('原正文')
    await input('<p>人工继续输入</p>')
    expect(initial.onChange).not.toHaveBeenCalled()
    expect(editor().textContent).toBe('人工继续输入')
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('外部更新')
    expect(host.querySelector('.diagram-document__incoming')?.textContent).toContain('AI 更新正文')
  })

  it('sends the editing baseline for normal writes and accepts its own acknowledged document', async () => {
    const initial = props()
    await render(initial); focusEditor()
    await input('<p>人工正文</p>')
    const onChange = vi.mocked(initial.onChange)
    expect(onChange).toHaveBeenCalledWith(body('人工正文'), false, initial.document)
    await render({ ...initial, document: onChange.mock.calls[0][0], saveLabel: '恢复副本已更新' })
    expect(editor().textContent).toBe('人工正文')
    expect(host.querySelector('[role="alert"]')).toBeNull()
    await render({ ...initial, document: onChange.mock.calls[0][0], title: '别处更新后的标题' })
    expect(editor().textContent).toBe('人工正文')
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })

  it('lets the user adopt the external body and uses it as the next editing baseline', async () => {
    const initial = props(); const external = body('AI 更新正文')
    await render(initial); focusEditor(); await render({ ...initial, document: external })
    await input('<p>未应用的人工草稿</p>')
    await click('使用外部更新')
    expect(initial.onChange).not.toHaveBeenCalled()
    expect(editor().textContent).toBe('AI 更新正文')
    expect(host.querySelector('[role="alert"]')).toBeNull()
    await input('<p>基于新正文继续</p>')
    expect(initial.onChange).toHaveBeenLastCalledWith(body('基于新正文继续'), false, external)
  })

  it('keeps a rejected draft and retries explicit application against the newest external version', async () => {
    const onChange = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true)
    const initial = { ...props(), onChange }; const external = body('外部版本一')
    await render(initial); focusEditor(); await render({ ...initial, document: external })
    await input('<p>人工草稿</p>')
    await click('应用我的草稿')
    expect(onChange).toHaveBeenLastCalledWith(body('人工草稿'), true, external)
    expect(editor().textContent).toBe('人工草稿')
    expect(host.querySelector('[role="alert"]')).not.toBeNull()
    const newer = body('外部版本二')
    await render({ ...initial, document: newer })
    await click('应用我的草稿')
    expect(onChange).toHaveBeenLastCalledWith(body('人工草稿'), true, newer)
    expect(editor().textContent).toBe('人工草稿')
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })

  it('blocks save, image import and closing until an unresolved draft is handled', async () => {
    const initial = props()
    await render(initial); focusEditor(); await render({ ...initial, document: body('外部版本') })
    await input('<p>待处理草稿</p>')
    await act(() => editor().dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true })))
    const save = Array.from(host.querySelectorAll('button')).find(button => button.textContent === '保存项目')!
    const importButton = Array.from(host.querySelectorAll('button')).find(button => button.textContent === '插入图片')!
    expect(save.disabled).toBe(true); expect(importButton.disabled).toBe(true)
    await act(() => host.querySelector<HTMLButtonElement>('[aria-label="关闭节点文档"]')!.click())
    expect(initial.onSave).not.toHaveBeenCalled(); expect(initial.onClose).not.toHaveBeenCalled()
    expect(editor().textContent).toBe('待处理草稿')
  })

  it('refreshes image availability without replacing a focused text draft', async () => {
    const document: DiagramDocument = { blocks: [...body('图片前').blocks, { id: 'image', type: 'image', assetId: 'asset', alt: '参考' }] }
    const initial = props(document)
    await render(initial); focusEditor()
    await input(editor().innerHTML.replace('图片前', '人工修改'))
    const acknowledged = vi.mocked(initial.onChange).mock.calls[0][0]
    const asset = { variants: { full: 'data:image/png;base64,AA==' } } as StoredImageAssetRecord
    await render({ ...initial, document: acknowledged, imageAssets: { asset } })
    expect(editor().textContent).toContain('人工修改')
    expect(editor().querySelector('img')?.getAttribute('src')).toBe(asset.variants.full)
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })

  it('accepts images appended by its own import without reporting an external conflict', async () => {
    let finish!: () => void
    const onImportImages = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))
    const initial = { ...props(), onImportImages }
    await render(initial); focusEditor()
    const file = new File(['fixture'], 'reference.png', { type: 'image/png' })
    const fileInput = host.querySelector<HTMLInputElement>('input[type="file"]')!
    Object.defineProperty(fileInput, 'files', { value: [file], configurable: true })
    await act(() => fileInput.dispatchEvent(new Event('change', { bubbles: true })))
    expect(onImportImages).toHaveBeenCalledWith([file])
    const withImage: DiagramDocument = { blocks: [...initial.document.blocks, { id: 'imported', type: 'image', assetId: 'asset', alt: '参考' }] }
    await render({ ...initial, document: withImage })
    await act(() => finish())
    expect(host.querySelector('[role="alert"]')).toBeNull()
    expect(editor().querySelector('figure[data-diagram-image="imported"]')).not.toBeNull()
    expect(editor().textContent).toContain('原正文')
  })

  it('opens links in the external preview without navigating away from the unresolved draft', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const initial = props()
    await render(initial); focusEditor()
    await render({ ...initial, document: { blocks: [{ id: 'body', type: 'text', html: '<p><a href="https://example.com/reference">外部参考</a></p>' }] } })
    await input('<p>待保留草稿</p>')
    const link = host.querySelector<HTMLAnchorElement>('.diagram-document__incoming a')!
    const event = new MouseEvent('click', { bubbles: true, cancelable: true })
    await act(() => link.dispatchEvent(event))
    expect(event.defaultPrevented).toBe(true)
    expect(open).toHaveBeenCalledWith('https://example.com/reference', '_blank', 'noopener,noreferrer')
    expect(editor().textContent).toBe('待保留草稿')
    expect(initial.onChange).not.toHaveBeenCalled(); expect(initial.onClose).not.toHaveBeenCalled()
  })

  it('keeps an empty heading before an acknowledged image import rather than mistaking it for a cursor placeholder', async () => {
    let finish!: () => void
    const initial = { ...props({ blocks: [{ id: 'heading', type: 'text', html: '<h2><br></h2>' }] }),
      onImportImages: vi.fn(() => new Promise<void>(resolve => { finish = resolve })) }
    await render(initial); focusEditor()
    const fileInput = host.querySelector<HTMLInputElement>('input[type="file"]')!
    Object.defineProperty(fileInput, 'files', { value: [new File(['fixture'], 'reference.png', { type: 'image/png' })], configurable: true })
    await act(() => fileInput.dispatchEvent(new Event('change', { bubbles: true })))
    const withImage: DiagramDocument = { blocks: [...initial.document.blocks,
      { id: 'imported', type: 'image', assetId: 'asset', alt: '参考', widthPreset: 'half' },
      { id: 'cursor', type: 'text', html: '' }] }
    await render({ ...initial, document: withImage }); await act(() => finish())
    expect(host.querySelector('[role="alert"]')).toBeNull()
    expect(editor().querySelector('h2')).not.toBeNull()
    expect(editor().querySelector('figure[data-diagram-image="imported"]')).not.toBeNull()
  })

  it('resets a pending conflict when another node document is opened', async () => {
    const initial = props()
    await render(initial); focusEditor(); await render({ ...initial, document: body('外部版本') })
    await input('<p>上一节点草稿</p>')
    await render({ ...initial, nodeId: 'another-node', document: body('另一节点正文') })
    expect(editor().textContent).toBe('另一节点正文')
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })
})
