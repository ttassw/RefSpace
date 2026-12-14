import type { StoredImageOverlayStroke } from './flowStorage'

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

export function drawStoredImageOverlayStroke(
  context: CanvasRenderingContext2D,
  stroke: StoredImageOverlayStroke,
  width: number,
  height: number,
) {
  if (stroke.points.length === 0) {
    return
  }

  const lineWidth = Math.max(2, stroke.size * Math.min(width, height))

  context.save()
  context.lineCap = 'round'
  context.lineJoin = 'round'
  context.lineWidth = lineWidth
  context.globalCompositeOperation = stroke.mode === 'erase' ? 'destination-out' : 'source-over'
  context.strokeStyle = stroke.color

  if (stroke.points.length === 1) {
    const point = stroke.points[0]
    context.beginPath()
    context.arc(point.x * width, point.y * height, lineWidth / 2, 0, Math.PI * 2)
    context.fillStyle = stroke.mode === 'erase' ? '#000000' : stroke.color
    context.fill()
    context.restore()
    return
  }

  context.beginPath()
  stroke.points.forEach((point, index) => {
    const x = point.x * width
    const y = point.y * height

    if (index === 0) {
      context.moveTo(x, y)
      return
    }

    context.lineTo(x, y)
  })
  context.stroke()
  context.restore()
}

export function createImageOverlayPreviewDataUrl(
  strokes: StoredImageOverlayStroke[],
  naturalWidth: number,
  naturalHeight: number,
) {
  if (typeof document === 'undefined' || strokes.length === 0) {
    return null
  }

  const longestEdge = 1024
  const safeWidth = Math.max(1, naturalWidth || 1)
  const safeHeight = Math.max(1, naturalHeight || 1)
  const scale = Math.min(1, longestEdge / Math.max(safeWidth, safeHeight))
  const width = Math.max(1, Math.round(safeWidth * scale))
  const height = Math.max(1, Math.round(safeHeight * scale))
  const canvas = document.createElement('canvas')

  canvas.width = width
  canvas.height = height

  const context = canvas.getContext('2d')

  if (!context) {
    return null
  }

  context.clearRect(0, 0, width, height)

  for (const stroke of strokes) {
    drawStoredImageOverlayStroke(context, stroke, width, height)
  }

  try {
    return canvas.toDataURL('image/png')
  } catch {
    return null
  }
}

export function normalizeImageOverlayPoint(value: number) {
  return clamp(value, 0, 1)
}
