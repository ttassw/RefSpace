import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { NodeProps } from 'reactflow'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EditableTextNode, type EditableTextNodeData } from './EditableTextNode'

vi.mock('reactflow', () => ({
  Handle: () => null, NodeResizeControl: () => null,
  Position: { Top: 'top', Bottom: 'bottom', Left: 'left', Right: 'right' },
  ResizeControlVariant: { Handle: 'handle' },
}))

let host: HTMLDivElement
let root: Root
let unmounted: boolean
let nextFrame: number
let frames: Map<number, FrameRequestCallback>
let listeners: Map<string, Set<EventListenerOrEventListenerObject>>
const trackedEvents = new Set(['selectionchange', 'mousedown'])
const descriptors = new Map<string, PropertyDescriptor | undefined>()

beforeEach(() => {
  host = document.createElement('div'); document.body.append(host); root = createRoot(host); unmounted = false
  nextFrame = 0; frames = new Map(); listeners = new Map()
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => { const id = ++nextFrame; frames.set(id, callback); return id })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id) })
  const add = document.addEventListener.bind(document)
  const remove = document.removeEventListener.bind(document)
  vi.spyOn(document, 'addEventListener').mockImplementation((name, listener, options) => {
    if (trackedEvents.has(name) && listener) {
      const set = listeners.get(name) ?? new Set<EventListenerOrEventListenerObject>()
      set.add(listener); listeners.set(name, set)
    }
    add(name, listener, options)
  })
  vi.spyOn(document, 'removeEventListener').mockImplementation((name, listener, options) => {
    if (trackedEvents.has(name) && listener) listeners.get(name)?.delete(listener)
    remove(name, listener, options)
  })
  for (const name of ['setPointerCapture', 'releasePointerCapture', 'hasPointerCapture']) {
    descriptors.set(name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name))
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, value: () => name === 'hasPointerCapture' ? false : undefined })
  }
})
afterEach(async () => {
  if (!unmounted) await act(() => root.unmount())
  host.remove(); document.getSelection()?.removeAllRanges()
  for (const [name, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor)
    else Reflect.deleteProperty(HTMLElement.prototype, name)
  }
})

function data(): EditableTextNodeData {
  return {
    title: '参考', contentHtml: '<p>选择文字 https://example.com/reference</p>',
    promptBlocks: [
      { id: 'a', contentHtml: '<p>选择文字 https://example.com/reference</p>' },
      { id: 'b', contentHtml: '<p>第二段</p>' },
    ],
    onTitleChange: vi.fn(), onContentChange: vi.fn(), onPromptBlocksChange: vi.fn(),
    onEditStart: vi.fn(), onEditEnd: vi.fn(),
  }
}
async function renderNodes(count: number, first = data()) {
  await act(() => root.render(Array.from({ length: count }, (_, index) =>
    <EditableTextNode key={index} {...({ id: `text-${index}`, selected: false, data: index === 0 ? first : data() } as NodeProps<EditableTextNodeData>)} />,
  )))
  return first
}
async function flushFrame() {
  const pending = [...frames.values()]; frames.clear()
  await act(() => { for (const callback of pending) callback(0) })
}
async function beginContentEditing() {
  const preview = host.querySelector<HTMLElement>('.editable-node__content--preview')!
  await act(() => preview.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })))
  await flushFrame(); await flushFrame()
  return host.querySelector<HTMLElement>('.editable-node__content--editing')!
}
const count = (name: string) => listeners.get(name)?.size ?? 0

describe('text node active interaction subscriptions', () => {
  it('keeps idle nodes out of global selection and outside-click processing', async () => {
    await renderNodes(66)
    expect(count('selectionchange')).toBe(0); expect(count('mousedown')).toBe(0)
    await act(() => {
      document.dispatchEvent(new Event('selectionchange'))
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    })
    expect(frames.size).toBe(0)
  })

  it('subscribes only the active content editor and batches repeated selection events into one frame', async () => {
    await renderNodes(20)
    await beginContentEditing()
    expect(count('selectionchange')).toBe(1); expect(count('mousedown')).toBe(1)
    await act(() => {
      for (let i = 0; i < 12; i += 1) document.dispatchEvent(new Event('selectionchange'))
    })
    expect(frames.size).toBe(1)
    await flushFrame()
    await act(() => document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    expect(count('selectionchange')).toBe(0); expect(count('mousedown')).toBe(0)
    expect(frames.size).toBe(0)
  })

  it('preserves the format toolbar selection while idle siblings do not consume the event', async () => {
    const initial = await renderNodes(12)
    const content = await beginContentEditing()
    const range = document.createRange()
    range.selectNodeContents(content)
    Object.defineProperty(range, 'getBoundingClientRect', { value: () => ({ x: 100, y: 100, top: 100, left: 100, width: 90, height: 20 }) })
    const originalClone = range.cloneRange.bind(range)
    vi.spyOn(range, 'cloneRange').mockImplementation(() => {
      const clone = originalClone()
      Object.defineProperty(clone, 'getBoundingClientRect', { value: () => ({ x: 100, y: 100, top: 100, left: 100, width: 90, height: 20 }) })
      return clone
    })
    document.getSelection()?.removeAllRanges(); document.getSelection()?.addRange(range)
    await act(() => document.dispatchEvent(new Event('selectionchange')))
    await flushFrame()
    const bold = document.querySelector<HTMLButtonElement>('.node-toolbar__button')!
    expect(bold).not.toBeNull()
    const exec = vi.fn(() => true)
    const previous = Object.getOwnPropertyDescriptor(document, 'execCommand')
    Object.defineProperty(document, 'execCommand', { configurable: true, value: exec })
    try {
      await act(() => bold.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })))
      expect(exec).toHaveBeenCalledWith('bold', false, undefined)
      expect(document.getSelection()?.isCollapsed).toBe(false)
      expect(initial.onPromptBlocksChange).toHaveBeenCalled()
      expect(frames.size).toBe(1)
    } finally {
      if (previous) Object.defineProperty(document, 'execCommand', previous)
      else Reflect.deleteProperty(document, 'execCommand')
    }
  })

  it('listens for outside clicks only while a paragraph menu is open', async () => {
    await renderNodes(10)
    const handle = host.querySelector<HTMLButtonElement>('[aria-label="段落操作"]')!
    await act(() => {
      handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1, clientX: 10, clientY: 10 }))
      handle.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 1, clientX: 10, clientY: 10 }))
    })
    const menu = document.querySelector('.editable-node__block-menu')!
    expect(menu).not.toBeNull()
    expect(count('selectionchange')).toBe(0); expect(count('mousedown')).toBe(1)
    await act(() => menu.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    expect(document.querySelector('.editable-node__block-menu')).not.toBeNull()
    await act(() => document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    expect(document.querySelector('.editable-node__block-menu')).toBeNull()
    expect(count('mousedown')).toBe(0)
  })

  it('keeps title focus and outside-click exit without subscribing to content selection', async () => {
    const initial = await renderNodes(8)
    const title = host.querySelector('.editable-node__title-text')!
    await act(() => title.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })))
    await flushFrame()
    expect(document.activeElement).toBe(host.querySelector('.editable-node__title--editing'))
    expect(initial.onEditStart).toHaveBeenCalledOnce()
    expect(count('selectionchange')).toBe(0); expect(count('mousedown')).toBe(1)
    await act(() => document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    expect(host.querySelector('.editable-node__title--editing')).toBeNull()
    expect(initial.onEditEnd).toHaveBeenCalledOnce()
    expect(count('mousedown')).toBe(0); expect(frames.size).toBe(0)
  })

  it('keeps right-click menus open for internal clicks and dismisses them outside', async () => {
    await renderNodes(8)
    const node = host.querySelector('.editable-node')!
    await act(() => node.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
    const menu = host.querySelector('.editable-node__context-menu')!
    expect(menu).not.toBeNull()
    expect(count('selectionchange')).toBe(0); expect(count('mousedown')).toBe(1)
    await act(() => menu.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    expect(host.querySelector('.editable-node__context-menu')).not.toBeNull()
    await act(() => document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    expect(host.querySelector('.editable-node__context-menu')).toBeNull()
    expect(count('mousedown')).toBe(0); expect(frames.size).toBe(0)
  })

  it('preserves web links as separate-tab links without starting editing or dragging', async () => {
    await renderNodes(4)
    const link = host.querySelector<HTMLAnchorElement>('.editable-node__content--preview a')!
    expect(link.href).toBe('https://example.com/reference'); expect(link.target).toBe('_blank')
    expect(link.rel).toBe('noopener noreferrer'); expect(link.draggable).toBe(false)
    const bubbled = vi.fn()
    document.addEventListener('mousedown', bubbled)
    await act(() => {
      link.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
      link.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    })
    expect(bubbled).not.toHaveBeenCalled()
    expect(host.querySelector('.editable-node__content--editing')).toBeNull()
    document.removeEventListener('mousedown', bubbled)
  })

  it('cancels a queued toolbar frame when the active node unmounts', async () => {
    await renderNodes(1); await beginContentEditing()
    await act(() => document.dispatchEvent(new Event('selectionchange')))
    expect(frames.size).toBe(1)
    await act(() => root.unmount()); unmounted = true
    expect(count('selectionchange')).toBe(0); expect(count('mousedown')).toBe(0)
    expect(frames.size).toBe(0)
  })

  it('keeps HTML paragraph dragging functional without installing idle global listeners', async () => {
    const initial = await renderNodes(3)
    const sections = host.querySelectorAll<HTMLElement>('.editable-node:first-child .editable-node__block')
    const first = sections[0]; const second = sections[1]
    const values = new Map<string, string>()
    const transfer = { setData: (key: string, value: string) => values.set(key, value), getData: (key: string) => values.get(key) ?? '', effectAllowed: '', dropEffect: '' }
    const previous = Object.getOwnPropertyDescriptor(document, 'elementFromPoint')
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => first })
    try {
      const start = new Event('dragstart', { bubbles: true, cancelable: true })
      Object.defineProperty(start, 'dataTransfer', { value: transfer })
      await act(() => second.dispatchEvent(start))
      const drop = new MouseEvent('drop', { bubbles: true, cancelable: true, clientX: 0, clientY: 0 })
      Object.defineProperty(drop, 'dataTransfer', { value: transfer })
      await act(() => first.dispatchEvent(drop))
      expect(initial.onPromptBlocksChange).toHaveBeenCalledWith([
        initial.promptBlocks![1], initial.promptBlocks![0],
      ])
      expect(count('selectionchange')).toBe(0); expect(count('mousedown')).toBe(0)
    } finally {
      if (previous) Object.defineProperty(document, 'elementFromPoint', previous)
      else Reflect.deleteProperty(document, 'elementFromPoint')
    }
  })
})
