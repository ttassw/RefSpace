import {
  getImageAnnotationGeometry,
  getImageAnnotationNoteGeometry,
  imageAnnotationNoteStyle,
  type ImageAnnotationMark,
  type ImageAnnotationNote,
} from './imageAnnotations'

function drawAnnotation(
  context: CanvasRenderingContext2D, mark: ImageAnnotationMark, width: number, height: number,
) {
  const geometry = getImageAnnotationGeometry(mark, width, height)
  context.strokeStyle = mark.color
  context.fillStyle = mark.color

  if (geometry.type === 'text') {
    context.font = `${geometry.fontWeight} ${geometry.fontSize}px ${geometry.fontFamily}`
    context.textAlign = 'left'
    context.textBaseline = 'alphabetic'
    context.strokeStyle = '#000'
    context.lineWidth = geometry.outlineWidth
    for (const { text, x, y } of geometry.lines) {
      context.strokeText(text, x, y)
      context.fillText(text, x, y)
    }
    return
  }

  context.lineWidth = geometry.strokeWidth
  if (geometry.type === 'rectangle') {
    context.strokeRect(geometry.x, geometry.y, geometry.width, geometry.height)
    return
  }

  context.beginPath()
  context.moveTo(geometry.startX, geometry.startY)
  context.lineTo(geometry.endX, geometry.endY)
  context.stroke()
  const [tip, left, right] = geometry.head
  context.beginPath()
  context.moveTo(tip.x, tip.y)
  context.lineTo(left.x, left.y)
  context.lineTo(right.x, right.y)
  context.closePath()
  context.fill()
}

function drawAnnotationNote(
  context: CanvasRenderingContext2D, note: ImageAnnotationNote, number: number, width: number, height: number,
) {
  const { cx, cy, radius, strokeWidth, fontSize, region } = getImageAnnotationNoteGeometry(note, width, height)
  const style = imageAnnotationNoteStyle
  context.lineWidth = strokeWidth
  if (region) {
    context.strokeStyle = style.fill
    context.strokeRect(region.x, region.y, region.width, region.height)
  }

  context.beginPath()
  context.arc(cx, cy, radius, 0, Math.PI * 2)
  context.fillStyle = style.fill
  context.fill()
  context.strokeStyle = style.stroke
  context.stroke()
  context.fillStyle = style.text
  context.font = `${style.fontWeight} ${fontSize}px ${style.fontFamily}`
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText(String(number), cx, cy)
}

function renderAnnotatedPng(
  image: HTMLImageElement, marks: readonly ImageAnnotationMark[], notes: readonly ImageAnnotationNote[],
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas')
    const { naturalWidth, naturalHeight } = image
    canvas.width = naturalWidth
    canvas.height = naturalHeight
    const releaseCanvas = () => {
      canvas.width = 0
      canvas.height = 0
    }

    try {
      const context = canvas.getContext('2d')
      if (!context) throw new Error('无法创建图片剪贴板画布')
      context.drawImage(image, 0, 0)
      context.lineCap = 'round'
      context.lineJoin = 'round'
      for (const mark of marks) drawAnnotation(context, mark, naturalWidth, naturalHeight)
      notes.forEach((note, index) => drawAnnotationNote(context, note, index + 1, naturalWidth, naturalHeight))
      canvas.toBlob(blob => {
        releaseCanvas()
        if (blob) resolve(blob)
        else reject(new Error('标注图转换失败'))
      }, 'image/png')
    } catch (error) {
      releaseCanvas()
      reject(error)
    }
  })
}

async function loadClipboardPng(
  image: HTMLImageElement, marks: readonly ImageAnnotationMark[], notes: readonly ImageAnnotationNote[],
) {
  try {
    return await renderAnnotatedPng(image, marks, notes)
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== 'SecurityError') throw error
  }

  // A visible remote image can still taint a canvas. Retry using the source's CORS permission.
  let objectUrl: string | undefined
  try {
    const source = new URL(image.currentSrc || image.src, document.baseURI)
    if (source.protocol !== 'https:' && source.protocol !== 'http:') throw new Error('无法读取图片来源')
    const response = await fetch(source, {
      mode: 'cors',
      credentials: 'omit',
      cache: 'force-cache',
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) throw new Error('无法读取网页图片')
    objectUrl = URL.createObjectURL(await response.blob())
    const corsImage = new Image()
    corsImage.src = objectUrl
    await corsImage.decode()
    return await renderAnnotatedPng(corsImage, marks, notes)
  } catch (error) {
    throw new Error('这张网页图片无法复制。可把原图作为本地图片导入后再复制标注图。', { cause: error })
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl)
  }
}

export async function copyAnnotatedImage(
  image: HTMLImageElement, marks: readonly ImageAnnotationMark[], notes: readonly ImageAnnotationNote[] = [],
) {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    throw new Error('当前浏览器不支持复制图片')
  }
  if (!image.complete || image.naturalWidth <= 0 || image.naturalHeight <= 0) {
    throw new Error('图片尚未加载完成')
  }

  let encodingError: unknown
  // Call write in the button's activation, before asynchronous PNG encoding begins.
  const png = Promise.resolve().then(() => loadClipboardPng(image, marks, notes)).catch((error: unknown) => {
    encodingError = error
    throw error
  })
  // Some browsers reject a write without consuming its data promise.
  void png.catch(() => {})
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
  } catch (error) {
    if (encodingError instanceof Error) throw encodingError
    throw new Error('浏览器没有完成复制，请检查剪贴板权限后重试。', { cause: error })
  }
}
