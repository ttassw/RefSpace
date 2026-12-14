import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ImageAnnotationMark } from '../lib/imageAnnotations'
import { ImageAnnotationLayer, type ImageAnnotationTool } from './ImageAnnotationLayer'

const onChange = vi.fn()
let root: Root
let host: HTMLDivElement

beforeEach(() => {
  onChange.mockReset()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

function Fixture({ initialMarks, tool, editable }: {
  initialMarks: ImageAnnotationMark[]; tool: ImageAnnotationTool; editable: boolean
}) {
  const [marks, setMarks] = useState(initialMarks)
  return <ImageAnnotationLayer imageWidth={800} imageHeight={400} marks={marks} tool={tool}
    onChange={editable ? next => { onChange(next); setMarks(next) } : undefined} />
}

async function render(tool: ImageAnnotationTool, initialMarks: ImageAnnotationMark[] = [], editable = true) {
  await act(async () => root.render(<Fixture initialMarks={initialMarks} tool={tool} editable={editable} />))
  const svg = host.querySelector('svg')!
  vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue(new DOMRect(50, 100, 400, 200))
  return svg
}

async function pointer(target: Element, type: string, x: number, y: number, pointerId = 1) {
  await act(async () => target.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, button: 0, pointerId, clientX: x, clientY: y,
  })))
}

it('maps markers to the visible image bounds and commits once after a drag', async () => {
  const svg = await render('rectangle')
  await pointer(svg, 'pointerdown', 150, 150)
  await pointer(svg, 'pointermove', 320, 240)
  expect(svg.querySelector('rect')).not.toBeNull()
  expect(onChange).not.toHaveBeenCalled()

  await pointer(svg, 'pointerup', 350, 250)
  expect(onChange).toHaveBeenCalledExactlyOnceWith([
    expect.objectContaining({ type: 'rectangle', x: 0.25, y: 0.25, width: 0.5, height: 0.5 }),
  ])
  expect(svg.querySelector('rect')?.getAttribute('x')).toBe('200')
  expect(svg.querySelector('rect')?.getAttribute('width')).toBe('400')
})

it('ignores other pointers and discards a canceled gesture', async () => {
  const svg = await render('arrow')
  await pointer(svg, 'pointerdown', 150, 150)
  await pointer(svg, 'pointermove', 350, 250, 2)
  expect(svg.querySelector('polygon')).toBeNull()
  await pointer(svg, 'pointermove', 350, 250)
  expect(svg.querySelector('polygon')).not.toBeNull()
  await pointer(svg, 'pointercancel', 350, 250)
  await pointer(svg, 'pointerup', 350, 250)
  expect(svg.querySelector('polygon')).toBeNull()
  expect(onChange).not.toHaveBeenCalled()
})

it('resizes one endpoint and deletes only the selected annotation', async () => {
  const arrow: ImageAnnotationMark = {
    id: 'arrow', type: 'arrow', color: '#ff505f', startX: 0.25, startY: 0.25, endX: 0.75, endY: 0.75,
  }
  const text: ImageAnnotationMark = { id: 'text', type: 'text', color: '#ffffff', x: 0.1, y: 0.7, text: '主按钮再醒目一点' }
  const svg = await render('select', [arrow, text])
  const line = svg.querySelector('line')!
  await pointer(line, 'pointerdown', 250, 200)
  await pointer(svg, 'pointerup', 250, 200)

  const endpoint = svg.querySelector('[data-annotation-handle="start"]')!
  await pointer(endpoint, 'pointerdown', 150, 150)
  await pointer(svg, 'pointerup', 250, 200)
  expect(onChange).toHaveBeenCalledExactlyOnceWith([{ ...arrow, startX: 0.5, startY: 0.5 }, text])
  await act(async () => svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true })))
  expect(onChange).toHaveBeenLastCalledWith([text])
})

it('edits existing multiline text in place after double-click', async () => {
  const mark: ImageAnnotationMark = { id: 'text', type: 'text', color: '#ffffff', x: 0.25, y: 0.25, text: '检查 UI' }
  const svg = await render('select', [mark])
  const textMark = svg.querySelector('text')!
  const setPointerCapture = vi.fn()
  const releasePointerCapture = vi.fn()
  Object.assign(textMark, { setPointerCapture, hasPointerCapture: () => true, releasePointerCapture })
  await pointer(textMark, 'pointerdown', 150, 160)
  await pointer(textMark, 'pointerup', 150, 160)
  expect(setPointerCapture).toHaveBeenCalledWith(1)
  expect(releasePointerCapture).toHaveBeenCalledWith(1)
  const previousHitTest = Object.getOwnPropertyDescriptor(document, 'elementFromPoint')
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => textMark })
  try {
    await act(async () => svg.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 150, clientY: 160 })))
  } finally {
    if (previousHitTest) Object.defineProperty(document, 'elementFromPoint', previousHitTest)
    else Reflect.deleteProperty(document, 'elementFromPoint')
  }
  const dialog = document.querySelector<HTMLDialogElement>('dialog[open]')!
  const textarea = dialog.querySelector('textarea')!
  expect(textarea.value).toBe(mark.text)
  const revised = '主按钮加粗\n压低说明文字'
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, revised)
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!.click())
  expect(onChange).toHaveBeenCalledExactlyOnceWith([{ ...mark, text: revised }])
  expect(document.querySelector('dialog')).toBeNull()
  expect(svg.querySelectorAll('text tspan')).toHaveLength(2)
})
