type AnnotationPoint = { x: number; y: number }

type ImageAnnotationShape =
  | ({ type: 'rectangle'; width: number; height: number } & AnnotationPoint)
  | { type: 'arrow'; startX: number; startY: number; endX: number; endY: number }
  | ({ type: 'text'; text: string } & AnnotationPoint)

/** Coordinates are fractions of the full image, independent of the preview's zoom. */
export type ImageAnnotationMark = ImageAnnotationShape & { id: string; color: string }

/** A normalized point is a note with both width and height set to zero. */
export type ImageAnnotationNote = AnnotationPoint & { id: string; text: string; width: number; height: number }

export type ImageAnnotations = {
  borderColor: string
  marks: ImageAnnotationMark[]
  notes?: ImageAnnotationNote[]
}

export const imageAnnotationColors = ['#ff505f', '#ffbf47', '#43d6a2', '#5ca8ff', '#b58aff', '#ffffff'] as const
export const defaultImageAnnotationMarkColor: string = imageAnnotationColors[0]
export const defaultImageAnnotationBorderColor: string = imageAnnotationColors[1]
export const maxImageAnnotationMarks = 200
export const maxImageAnnotationTextLength = 200
export const maxImageAnnotationNotes = 99
export const maxImageAnnotationNoteLength = 1000
export const imageAnnotationNoteStyle = {
  fill: '#ffbf47',
  stroke: '#211708',
  text: '#211708',
  fontFamily: 'system-ui, sans-serif',
  fontWeight: 700,
} as const

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
}

function normalizeColor(value: unknown, fallback: string) {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? value.toLowerCase() : fallback
}

function fraction(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  return Math.min(1, Math.max(0, value))
}

function normalizeMark(value: unknown): ImageAnnotationMark | undefined {
  const mark = asRecord(value)
  if (!mark || typeof mark.id !== 'string') return

  const id = mark.id.trim().slice(0, 80)
  if (!id) return

  const color = normalizeColor(mark.color, defaultImageAnnotationMarkColor)
  if (mark.type === 'arrow') {
    const startX = fraction(mark.startX)
    const startY = fraction(mark.startY)
    const endX = fraction(mark.endX)
    const endY = fraction(mark.endY)
    if (startX === undefined || startY === undefined || endX === undefined || endY === undefined
      || (startX === endX && startY === endY)) return
    return { id, color, type: 'arrow', startX, startY, endX, endY }
  }

  const x = fraction(mark.x)
  const y = fraction(mark.y)
  if (x === undefined || y === undefined) return

  if (mark.type === 'rectangle') {
    const width = Math.min(fraction(mark.width) ?? 0, 1 - x)
    const height = Math.min(fraction(mark.height) ?? 0, 1 - y)
    if (width === 0 || height === 0) return
    return { id, color, type: 'rectangle', x, y, width, height }
  }

  if (mark.type === 'text' && typeof mark.text === 'string') {
    const text = Array.from(mark.text.trim().replace(/\r\n?/g, '\n').replace(/\t/g, ' ')
      .slice(0, 2 * maxImageAnnotationTextLength)).slice(0, maxImageAnnotationTextLength).join('').trimEnd()
    if (text) return { id, color, type: 'text', x, y, text }
  }
}

function normalizeNote(value: unknown): ImageAnnotationNote | undefined {
  const note = asRecord(value)
  if (!note || typeof note.id !== 'string' || typeof note.text !== 'string') return

  const id = note.id.trim().slice(0, 80)
  const text = Array.from(note.text.trim().replace(/\r\n?/g, '\n').slice(0, 2 * maxImageAnnotationNoteLength))
    .slice(0, maxImageAnnotationNoteLength).join('').trimEnd()
  if (!id || !text) return

  const x = fraction(note.x)
  const y = fraction(note.y)
  const rawWidth = note.width
  const rawHeight = note.height
  if (x === undefined || y === undefined
    || typeof rawWidth !== 'number' || !Number.isFinite(rawWidth) || rawWidth < 0
    || typeof rawHeight !== 'number' || !Number.isFinite(rawHeight) || rawHeight < 0) return

  if (rawWidth === 0 && rawHeight === 0) return { id, text, x, y, width: 0, height: 0 }

  const width = Math.min(rawWidth, 1 - x)
  const height = Math.min(rawHeight, 1 - y)
  if (width > 0 && height > 0) return { id, text, x, y, width, height }
}

export function normalizeImageAnnotations(value: unknown): ImageAnnotations | undefined {
  const annotations = asRecord(value)
  if (!annotations) return

  const borderColor = normalizeColor(annotations.borderColor, defaultImageAnnotationBorderColor)
  const marks: ImageAnnotationMark[] = []
  const ids = new Set<string>()
  if (Array.isArray(annotations.marks)) {
    for (const value of annotations.marks.slice(0, maxImageAnnotationMarks)) {
      const mark = normalizeMark(value)
      if (!mark || ids.has(mark.id)) continue
      marks.push(mark)
      ids.add(mark.id)
    }
  }
  const notes: ImageAnnotationNote[] = []
  if (Array.isArray(annotations.notes)) {
    ids.clear()
    for (const value of annotations.notes.slice(0, maxImageAnnotationNotes)) {
      const note = normalizeNote(value)
      if (!note || ids.has(note.id)) continue
      notes.push(note)
      ids.add(note.id)
    }
  }
  // Only include the new field when present so older boards keep their signatures.
  if (notes.length) return { borderColor, marks, notes }
  if (marks.length || borderColor !== defaultImageAnnotationBorderColor) return { borderColor, marks }
}

export function formatImageAnnotationNotes(notes: readonly ImageAnnotationNote[]) {
  return notes.map(({ text }, index) => {
    const prefix = `${index + 1}. `
    return prefix + text.trim().replace(/\r\n?/g, '\n').replace(/\n/g, `\n${' '.repeat(prefix.length)}`)
  }).join('\n')
}

/** The preview and PNG place the same numbered badge in full-image coordinates. */
export function getImageAnnotationNoteGeometry(note: ImageAnnotationNote, imageWidth: number, imageHeight: number) {
  const shortEdge = Math.min(imageWidth, imageHeight)
  const radius = shortEdge * 0.035
  const strokeWidth = shortEdge * 0.006
  const inset = radius + strokeWidth / 2
  const x = note.x * imageWidth
  const y = note.y * imageHeight
  const region = note.width > 0 && note.height > 0
    ? { x, y, width: note.width * imageWidth, height: note.height * imageHeight }
    : null

  return {
    cx: Math.max(inset, Math.min(imageWidth - inset, x)),
    cy: Math.max(inset, Math.min(imageHeight - inset, y)),
    radius,
    strokeWidth,
    fontSize: radius * 1.1,
    region,
  }
}

export type ImageAnnotationGeometry =
  | { type: 'rectangle'; x: number; y: number; width: number; height: number; strokeWidth: number }
  | {
    type: 'arrow'
    startX: number
    startY: number
    endX: number
    endY: number
    head: [AnnotationPoint, AnnotationPoint, AnnotationPoint]
    strokeWidth: number
  }
  | {
    type: 'text'
    lines: (AnnotationPoint & { text: string })[]
    fontSize: number
    fontFamily: string
    fontWeight: number
    outlineWidth: number
  }

function wrapTextByCharacters(text: string, lineLength: number) {
  return text.split('\n').flatMap(paragraph => {
    const characters = Array.from(paragraph)
    if (!characters.length) return ['']
    const lines: string[] = []
    for (let index = 0; index < characters.length; index += lineLength) {
      lines.push(characters.slice(index, index + lineLength).join(''))
    }
    return lines
  })
}

/** The editor and PNG use the same geometry in full-image pixel coordinates. */
export function getImageAnnotationGeometry(
  mark: ImageAnnotationMark, imageWidth: number, imageHeight: number,
): ImageAnnotationGeometry {
  const shortEdge = Math.min(imageWidth, imageHeight)
  const strokeWidth = shortEdge * 0.008
  if (mark.type === 'rectangle') {
    return {
      type: 'rectangle',
      x: mark.x * imageWidth,
      y: mark.y * imageHeight,
      width: mark.width * imageWidth,
      height: mark.height * imageHeight,
      strokeWidth,
    }
  }

  if (mark.type === 'arrow') {
    const startX = mark.startX * imageWidth
    const startY = mark.startY * imageHeight
    const endX = mark.endX * imageWidth
    const endY = mark.endY * imageHeight
    const angle = Math.atan2(endY - startY, endX - startX)
    const headLength = Math.min(Math.hypot(endX - startX, endY - startY) * 0.65, strokeWidth * 4)
    const headHalfWidth = headLength * 0.55
    const baseX = endX - Math.cos(angle) * headLength
    const baseY = endY - Math.sin(angle) * headLength
    return {
      type: 'arrow', startX, startY, endX, endY, strokeWidth,
      head: [
        { x: endX, y: endY },
        { x: baseX + Math.sin(angle) * headHalfWidth, y: baseY - Math.cos(angle) * headHalfWidth },
        { x: baseX - Math.sin(angle) * headHalfWidth, y: baseY + Math.cos(angle) * headHalfWidth },
      ],
    }
  }

  const preferredFontSize = shortEdge * 0.043
  // Reserve room for wide CJK and emoji glyphs even when a text mark sits near the edge.
  const lineLength = Math.max(1, Math.floor(imageWidth * 0.78 / (preferredFontSize * 1.15)))
  const lines = wrapTextByCharacters(mark.text, lineLength)
  const fontSize = Math.min(preferredFontSize, imageHeight / (2 + lines.length * 1.28))
  const padding = fontSize * 0.45
  const estimatedWidth = Math.max(...lines.map(line => Array.from(line).length)) * fontSize * 1.15
  const lineHeight = fontSize * 1.28
  const x = Math.max(padding, Math.min(mark.x * imageWidth, imageWidth - estimatedWidth - padding))
  const y = Math.max(padding, Math.min(mark.y * imageHeight, imageHeight - lines.length * lineHeight - padding))
  return {
    type: 'text',
    lines: lines.map((text, index) => ({ text, x, y: y + fontSize + index * lineHeight })),
    fontSize,
    fontFamily: 'system-ui, sans-serif',
    fontWeight: 600,
    outlineWidth: fontSize * 0.15,
  }
}
