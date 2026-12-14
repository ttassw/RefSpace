import { act, Profiler } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ImageViewerOverlay } from './MediaViewerOverlays'
import type { ImageAnnotations } from '../lib/imageAnnotations'

let root: Root
let host: HTMLDivElement
const onClose = vi.fn()
const onRender = vi.fn()
const frames = new Map<number, FrameRequestCallback>()

async function renderPreview(annotations?: ImageAnnotations) {
  await act(async () => root.render(<Profiler id="preview" onRender={onRender}>
    <ImageViewerOverlay onClose={onClose} annotations={annotations}
      viewer={{ nodeId: 'image', title: '场景参考', src: 'original-image.png' }} />
  </Profiler>))
}

async function nextFrame() {
  const callbacks = [...frames.values()]
  frames.clear()
  await act(async () => callbacks.forEach(callback => callback(performance.now())))
}

beforeEach(async () => {
  onClose.mockReset()
  onRender.mockClear()
  frames.clear()
  let frameId = 0
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
    frames.set(++frameId, callback)
    return frameId
  })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id) })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await renderPreview()
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

function element(selector: string) {
  const result = host.querySelector<HTMLElement>(selector)
  expect(result, selector).toBeTruthy()
  return result!
}

async function click(selector: string) {
  await act(async () => {
    const target = element(selector)
    target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1 }))
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    target.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1 }))
    target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }))
    target.click()
  })
}

it.each(['.image-viewer-overlay', '.image-viewer-overlay__frame', '.image-viewer-overlay__stage'])(
  'closes when clicking empty preview space at %s', async selector => {
    await click(selector)
    expect(onClose).toHaveBeenCalledOnce()
  },
)

it('keeps the actual image and title interactive, while the close button closes once', async () => {
  await click('.image-viewer-overlay__image')
  await click('.image-viewer-overlay__title')
  expect(onClose).not.toHaveBeenCalled()
  await click('.image-viewer-overlay__close')
  expect(onClose).toHaveBeenCalledOnce()
})

async function pointer(selector: string, type: string, x = 100, y = 100, pointerId = 1) {
  await act(async () => element(selector).dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, button: 0, pointerId, isPrimary: pointerId === 1, clientX: x, clientY: y,
  })))
}

async function wheel(deltaY = -100, x = 0, y = 0) {
  await act(async () => element('.image-viewer-overlay__frame').dispatchEvent(new WheelEvent('wheel', {
    bubbles: true, cancelable: true, deltaY, clientX: x, clientY: y,
  })))
  await nextFrame()
}

function pictureTransform() {
  return element('.image-viewer-overlay__picture').style.transform
}

it('does not dismiss after a drag starts on the image and releases into empty space', async () => {
  await wheel()
  const image = element('.image-viewer-overlay__image')
  const setPointerCapture = vi.fn()
  image.setPointerCapture = setPointerCapture
  const initialTransform = pictureTransform()
  await pointer('.image-viewer-overlay__image', 'pointerdown')
  expect(setPointerCapture).toHaveBeenCalledWith(1)
  await pointer('.image-viewer-overlay__frame', 'pointermove', 150, 130)
  await nextFrame()
  expect(pictureTransform()).not.toBe(initialTransform)
  await pointer('.image-viewer-overlay__stage', 'pointerup', 150, 130)
  await act(async () => element('.image-viewer-overlay__stage').click())
  expect(onClose).not.toHaveBeenCalled()
  const releasedTransform = pictureTransform()
  await pointer('.image-viewer-overlay__frame', 'pointermove', 170, 150)
  await nextFrame()
  expect(pictureTransform()).toBe(releasedTransform)
  await click('.image-viewer-overlay__stage')
  expect(onClose).toHaveBeenCalledOnce()
})

it.each(['pointercancel', 'lostpointercapture'])('stops image panning on %s without closing', async cancelEvent => {
  await wheel()
  await pointer('.image-viewer-overlay__image', 'pointerdown')
  await pointer('.image-viewer-overlay__frame', 'pointermove', 150, 130)
  await nextFrame()
  const transform = pictureTransform()
  await pointer('.image-viewer-overlay__image', cancelEvent)
  await pointer('.image-viewer-overlay__frame', 'pointermove', 170, 150)
  await nextFrame()
  expect(pictureTransform()).toBe(transform)
  expect(onClose).not.toHaveBeenCalled()
  await click('.image-viewer-overlay__stage')
  expect(onClose).toHaveBeenCalledOnce()
})

it('keeps another pointer from moving the active image drag and retains double-click reset', async () => {
  await wheel()
  await pointer('.image-viewer-overlay__image', 'pointerdown')
  const initialTransform = pictureTransform()
  await pointer('.image-viewer-overlay__image', 'pointerdown', 160, 130, 2)
  await pointer('.image-viewer-overlay__frame', 'pointermove', 150, 130, 2)
  await pointer('.image-viewer-overlay__image', 'lostpointercapture', 150, 130, 2)
  await nextFrame()
  expect(pictureTransform()).toBe(initialTransform)
  await pointer('.image-viewer-overlay__frame', 'pointermove', 150, 130)
  await nextFrame()
  expect(pictureTransform()).not.toBe(initialTransform)
  await pointer('.image-viewer-overlay__frame', 'pointermove', 160, 140)
  await act(async () => element('.image-viewer-overlay__image').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
  await nextFrame()
  expect(pictureTransform()).toBe('translate(0px, 0px) scale(1)')
  expect(element('.image-viewer-overlay__picture').classList.contains('image-viewer-overlay__picture--zoomed')).toBe(false)
  expect(onClose).not.toHaveBeenCalled()
})

it('moves the annotated picture once per frame without React commits and uses the release position', async () => {
  await renderPreview({
    marks: [], borderColor: '#ffffff',
    notes: [{ id: 'note', x: 0.5, y: 0.4, width: 0, height: 0, text: '调整按钮' }],
  })
  const image = element('.image-viewer-overlay__image')
  Object.defineProperties(image, { naturalWidth: { value: 4096 }, naturalHeight: { value: 3072 } })
  await act(async () => image.dispatchEvent(new Event('load')))
  const picture = element('.image-viewer-overlay__picture')
  expect(picture.contains(element('[data-image-annotation-note-id="note"]'))).toBe(true)
  await wheel()
  await pointer('.image-viewer-overlay__image', 'pointerdown')
  const initial = pictureTransform()
  onRender.mockClear()
  const mutations: MutationRecord[] = []
  const observer = new MutationObserver(records => mutations.push(...records))
  observer.observe(picture, { attributes: true, attributeFilter: ['style'] })
  try {
    await pointer('.image-viewer-overlay__frame', 'pointermove', 104, 106)
    await pointer('.image-viewer-overlay__frame', 'pointermove', 115, 128)
    await pointer('.image-viewer-overlay__frame', 'pointermove', 151, 143)
    expect(pictureTransform()).toBe(initial)
    expect(frames.size).toBe(1)
    await nextFrame()
    expect(pictureTransform()).toBe('translate(51px, 43px) scale(1.08)')
    expect(mutations).toHaveLength(1)

    await pointer('.image-viewer-overlay__frame', 'pointermove', 159, 146)
    await pointer('.image-viewer-overlay__frame', 'pointerup', 161, 147)
    await nextFrame()
    expect(pictureTransform()).toBe('translate(61px, 47px) scale(1.08)')
    expect(onRender).not.toHaveBeenCalled()
  } finally {
    observer.disconnect()
  }
})

it('anchors wheel zoom to the pointer after a pan and centers the image at its original zoom', async () => {
  const bounds = new DOMRect(40, 20, 800, 600)
  vi.spyOn(element('.image-viewer-overlay__frame'), 'getBoundingClientRect').mockReturnValue(bounds)
  vi.spyOn(element('.image-viewer-overlay__stage'), 'getBoundingClientRect').mockReturnValue(bounds)
  await wheel(-100, 440, 320)
  await pointer('.image-viewer-overlay__image', 'pointerdown')
  await pointer('.image-viewer-overlay__frame', 'pointermove', 150, 130)
  await pointer('.image-viewer-overlay__frame', 'pointerup', 150, 130)
  await nextFrame()
  expect(pictureTransform()).toBe('translate(50px, 30px) scale(1.08)')
  await wheel(-100, 540, 290)

  const [, x, y, zoom] = /^translate\(([^,]+)px, ([^)]+)px\) scale\(([^)]+)\)$/.exec(pictureTransform())!
  // The pointer is at (100, -30) relative to the center of the viewport.
  expect((100 - Number(x)) / Number(zoom)).toBeCloseTo((100 - 50) / 1.08)
  expect((-30 - Number(y)) / Number(zoom)).toBeCloseTo((-30 - 30) / 1.08)
  await wheel(100, 540, 290)
  await wheel(100, 540, 290)
  expect(pictureTransform()).toBe('translate(0px, 0px) scale(1)')
})

it('retains Escape dismissal and cleans up both input and pending paint on unmount', async () => {
  await wheel()
  await pointer('.image-viewer-overlay__image', 'pointerdown')
  await pointer('.image-viewer-overlay__frame', 'pointermove', 140, 130)
  expect(frames.size).toBe(1)
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
  expect(onClose).toHaveBeenCalledOnce()
  await act(async () => root.unmount())
  expect(frames.size).toBe(0)
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
  expect(onClose).toHaveBeenCalledOnce()
  root = createRoot(host)
})
