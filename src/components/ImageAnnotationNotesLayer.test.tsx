import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ImageAnnotationNote } from '../lib/imageAnnotations'
import { ImageAnnotationNotesLayer } from './ImageAnnotationNotesLayer'

const onCreate = vi.fn()
const onSelect = vi.fn()
const notes: ImageAnnotationNote[] = [
  { id: 'point', text: 'Add an icon', x: 0.2, y: 0.25, width: 0, height: 0 },
  { id: 'region', text: 'Adjust the margin', x: 0.5, y: 0.6, width: 0.3, height: 0.25 },
]
let root: Root
let host: HTMLDivElement

beforeEach(() => {
  onCreate.mockReset()
  onSelect.mockReset()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

async function render(canCreate: boolean) {
  await act(async () => root.render(<ImageAnnotationNotesLayer
    notes={notes} imageWidth={800} imageHeight={400} canCreate={canCreate}
    selectedId="region" onSelect={onSelect} onCreate={onCreate}
  />))
  const surface = host.querySelector('.image-annotation-notes-layer__draw-surface')
  if (surface) vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue(new DOMRect(40, 80, 400, 200))
  return surface!
}

async function pointer(target: Element, type: string, x: number, y: number, pointerId = 1) {
  await act(async () => target.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, button: 0, isPrimary: true, pointerId, clientX: x, clientY: y,
  })))
}

it('assigns notes visible numbers in order and activates the matching item through pointer or keyboard', async () => {
  await render(false)
  expect(host.querySelector('.image-annotation-notes-layer__draw-surface')).toBeNull()
  const badges = [...host.querySelectorAll('[data-image-annotation-note-id]')]
  expect(badges.map(badge => badge.textContent)).toEqual(['1', '2'])
  expect(badges[1].getAttribute('aria-pressed')).toBe('true')
  await act(async () => badges[0].dispatchEvent(new MouseEvent('click', { bubbles: true })))
  await act(async () => badges[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })))
  expect(onSelect.mock.calls).toEqual([['point'], ['region']])
  expect(onCreate).not.toHaveBeenCalled()
})

it('creates a point on click and a normalized framed area on reverse drag', async () => {
  const surface = await render(true)
  await pointer(surface, 'pointerdown', 140, 130)
  await pointer(surface, 'pointerup', 140, 130)
  expect(onCreate).toHaveBeenLastCalledWith({ x: 0.25, y: 0.25, width: 0, height: 0 })
  await pointer(surface, 'pointerdown', 340, 230)
  await pointer(surface, 'pointermove', 140, 130)
  expect(host.querySelector('.image-annotation-notes-layer__region-preview')).not.toBeNull()
  expect(onCreate).toHaveBeenCalledTimes(1)
  await pointer(surface, 'pointerup', 140, 130)
  expect(onCreate).toHaveBeenCalledTimes(2)
  expect(onCreate).toHaveBeenLastCalledWith({ x: 0.25, y: 0.25, width: 0.5, height: 0.5 })
  expect(host.querySelector('.image-annotation-notes-layer__region-preview')).toBeNull()
})

it('discards canceled gestures and ignores a different pointer release', async () => {
  const surface = await render(true)
  await pointer(surface, 'pointerdown', 140, 130)
  await pointer(surface, 'pointermove', 340, 230)
  await pointer(surface, 'pointerup', 340, 230, 2)
  expect(onCreate).not.toHaveBeenCalled()
  expect(host.querySelector('.image-annotation-notes-layer__region-preview')).not.toBeNull()
  await pointer(surface, 'pointercancel', 340, 230)
  await pointer(surface, 'pointerup', 340, 230)
  expect(onCreate).not.toHaveBeenCalled()
  expect(host.querySelector('.image-annotation-notes-layer__region-preview')).toBeNull()
})
