import { afterEach, describe, expect, it, vi } from 'vitest'
import { copyAnnotatedImage } from './imageAnnotationClipboard'
import { formatImageAnnotationNotes, type ImageAnnotationMark, type ImageAnnotationNote } from './imageAnnotations'

class TestClipboardItem {
  readonly data: Record<string, Promise<Blob>>

  constructor(data: Record<string, Promise<Blob>>) {
    this.data = data
  }
}

const marks: ImageAnnotationMark[] = [
  { id: 'rect', type: 'rectangle', x: 0.25, y: 0.5, width: 0.5, height: 0.25, color: '#ff505f' },
  { id: 'arrow', type: 'arrow', startX: 0.125, startY: 0.25, endX: 0.75, endY: 0.5, color: '#43d6a2' },
  { id: 'text', type: 'text', x: 0.3, y: 0.65, text: '调整按钮\n让标题更醒目', color: '#ffffff' },
]

function setupClipboard() {
  const clipboardBlob = new Blob(['encoded'], { type: 'image/png' })
  const image = document.createElement('img')
  Object.defineProperties(image, {
    naturalWidth: { value: 1600 }, naturalHeight: { value: 800 }, complete: { value: true },
  })
  const context = {
    drawImage: vi.fn(), strokeRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
    closePath: vi.fn(), stroke: vi.fn(), fill: vi.fn(), strokeText: vi.fn(), fillText: vi.fn(), arc: vi.fn(),
  }
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue(context as unknown as CanvasRenderingContext2D)
  const toBlob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob')
    .mockImplementation(function (this: HTMLCanvasElement, callback, type) {
      expect(this.width).toBe(1600)
      expect(this.height).toBe(800)
      expect(type).toBe('image/png')
      callback(clipboardBlob)
    })
  const write = vi.fn(async ([item]: TestClipboardItem[]) => {
    expect(getContext).not.toHaveBeenCalled()
    expect(item.data['image/png']).toBeInstanceOf(Promise)
    await expect(item.data['image/png']).resolves.toBe(clipboardBlob)
  })
  vi.stubGlobal('ClipboardItem', TestClipboardItem)
  vi.stubGlobal('navigator', { clipboard: { write } })
  return { image, context, write, toBlob }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('copyAnnotatedImage', () => {
  it('keeps clipboard activation and writes a PNG composed from the full image and all marks', async () => {
    const { image, context, write } = setupClipboard()
    image.width = 200
    image.height = 100
    const pendingCopy = copyAnnotatedImage(image, marks)
    expect(write).toHaveBeenCalledOnce()
    expect(context.drawImage).not.toHaveBeenCalled()
    await pendingCopy

    expect(context.drawImage).toHaveBeenCalledWith(image, 0, 0)
    expect(context.strokeRect).toHaveBeenCalledWith(400, 400, 800, 200)
    expect(context.moveTo).toHaveBeenNthCalledWith(1, 200, 200)
    expect(context.lineTo).toHaveBeenNthCalledWith(1, 1200, 400)
    expect(context.strokeText).toHaveBeenCalledWith('调整按钮', expect.any(Number), expect.any(Number))
    expect(context.fillText).toHaveBeenCalledWith('让标题更醒目', expect.any(Number), expect.any(Number))
  })

  it('reports when the remote source forbids pixel copy and leaves the clipboard untouched', async () => {
    const { image, write, toBlob } = setupClipboard()
    image.src = 'https://example.test/reference.png'
    toBlob.mockImplementation(() => { throw new DOMException('Tainted canvas', 'SecurityError') })
    write.mockImplementation(async ([item]) => { await item.data['image/png'] })
    const fetch = vi.fn().mockRejectedValue(new TypeError('CORS blocked'))
    vi.stubGlobal('fetch', fetch)

    await expect(copyAnnotatedImage(image, marks)).rejects.toThrow('作为本地图片导入')
    expect(fetch).toHaveBeenCalledWith(new URL(image.src), expect.objectContaining({ mode: 'cors', credentials: 'omit' }))
  })

  it('prints the same ordered numbers on the image and in the separate text list', async () => {
    const { image, context } = setupClipboard()
    const notes: ImageAnnotationNote[] = [
      { id: 'region', x: 0.25, y: 0.5, width: 0.5, height: 0.25, text: '移动标题' },
      { id: 'point', x: 0.75, y: 0.25, width: 0, height: 0, text: '添加按钮' },
    ]
    await copyAnnotatedImage(image, [], notes)
    expect(context.strokeRect).toHaveBeenCalledExactlyOnceWith(400, 400, 800, 200)
    expect(context.fillText.mock.calls).toEqual([['1', 400, 400], ['2', 1200, 200]])
    expect(context.arc).toHaveBeenCalledTimes(2)
    expect(formatImageAnnotationNotes(notes)).toBe('1. 移动标题\n2. 添加按钮')
  })
})
