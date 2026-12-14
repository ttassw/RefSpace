import { useRef, useState, type PointerEvent } from 'react'
import {
  getImageAnnotationNoteGeometry,
  imageAnnotationNoteStyle,
  type ImageAnnotationNote,
} from '../lib/imageAnnotations'
import './image-annotation-notes-layer.css'

type NoteRegion = Pick<ImageAnnotationNote, 'x' | 'y' | 'width' | 'height'>
type Point = Pick<NoteRegion, 'x' | 'y'>
type NoteGesture = { pointerId: number; start: Point; bounds: DOMRect }

const minimumRegionSize = 5

function clampFraction(value: number) {
  return Math.min(1, Math.max(0, value))
}

function imagePoint(event: PointerEvent<SVGRectElement>, bounds: DOMRect): Point {
  return {
    x: clampFraction((event.clientX - bounds.left) / bounds.width),
    y: clampFraction((event.clientY - bounds.top) / bounds.height),
  }
}

function regionForPointer(gesture: NoteGesture, event: PointerEvent<SVGRectElement>): NoteRegion {
  const { start, bounds } = gesture
  const end = imagePoint(event, bounds)
  const width = Math.abs(end.x - start.x)
  const height = Math.abs(end.y - start.y)
  if (width * bounds.width < minimumRegionSize || height * bounds.height < minimumRegionSize) {
    return { ...start, width: 0, height: 0 }
  }
  return { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), width, height }
}

function NoteDrawSurface({ imageWidth, imageHeight, onCreate }: {
  imageWidth: number
  imageHeight: number
  onCreate: (region: NoteRegion) => void
}) {
  const gestureRef = useRef<NoteGesture | null>(null)
  const [regionPreview, setRegionPreview] = useState<NoteRegion | null>(null)

  function clearGesture(surface: SVGRectElement) {
    const pointerId = gestureRef.current?.pointerId
    gestureRef.current = null
    if (pointerId !== undefined && surface.hasPointerCapture?.(pointerId)) {
      surface.releasePointerCapture(pointerId)
    }
    setRegionPreview(null)
  }

  return <>
    <rect
      className="image-annotation-notes-layer__draw-surface"
      width={imageWidth}
      height={imageHeight}
      fill="transparent"
      tabIndex={-1}
      onPointerDown={event => {
        if (event.button !== 0 || event.isPrimary === false || gestureRef.current) return
        const bounds = event.currentTarget.getBoundingClientRect()
        if (!(bounds.width > 0 && bounds.height > 0)) return
        event.preventDefault()
        event.stopPropagation()
        gestureRef.current = { pointerId: event.pointerId, start: imagePoint(event, bounds), bounds }
        event.currentTarget.setPointerCapture?.(event.pointerId)
        event.currentTarget.focus()
      }}
      onPointerMove={event => {
        const gesture = gestureRef.current
        if (gesture?.pointerId !== event.pointerId) return
        event.stopPropagation()
        setRegionPreview(regionForPointer(gesture, event))
      }}
      onPointerUp={event => {
        const gesture = gestureRef.current
        if (gesture?.pointerId !== event.pointerId) return
        event.stopPropagation()
        const region = regionForPointer(gesture, event)
        clearGesture(event.currentTarget)
        onCreate(region)
      }}
      onPointerCancel={event => {
        if (gestureRef.current?.pointerId === event.pointerId) clearGesture(event.currentTarget)
      }}
      onLostPointerCapture={event => {
        if (gestureRef.current?.pointerId === event.pointerId) clearGesture(event.currentTarget)
      }}
      onKeyDown={event => {
        if (event.key !== 'Escape' || !gestureRef.current) return
        event.preventDefault()
        event.stopPropagation()
        clearGesture(event.currentTarget)
      }}
      onClick={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
      onWheel={event => {
        if (gestureRef.current) event.stopPropagation()
      }}
    />
    {regionPreview?.width && regionPreview.height ? <rect
      className="image-annotation-notes-layer__region-preview"
      x={regionPreview.x * imageWidth}
      y={regionPreview.y * imageHeight}
      width={regionPreview.width * imageWidth}
      height={regionPreview.height * imageHeight}
      fill="none"
      stroke={imageAnnotationNoteStyle.fill}
      strokeWidth={2}
      strokeDasharray="5 4"
      vectorEffect="non-scaling-stroke"
    /> : null}
  </>
}

export function ImageAnnotationNotesLayer({
  notes, imageWidth, imageHeight, selectedId, onSelect, canCreate = false, onCreate,
}: {
  notes: readonly ImageAnnotationNote[]
  imageWidth: number
  imageHeight: number
  selectedId: string | null
  onSelect: (id: string) => void
  canCreate?: boolean
  onCreate?: (region: NoteRegion) => void
}) {
  if (!(imageWidth > 0 && imageHeight > 0) || (!notes.length && !canCreate)) return null

  return <svg
    className={`image-annotation-notes-layer${canCreate ? ' image-annotation-notes-layer--creating' : ''}`}
    viewBox={`0 0 ${imageWidth} ${imageHeight}`}
    preserveAspectRatio="none"
    role="group"
    aria-label="图片编号批注"
  >
    {canCreate && onCreate ? <NoteDrawSurface
      imageWidth={imageWidth} imageHeight={imageHeight} onCreate={onCreate}
    /> : null}
    {notes.map((note, index) => {
      const number = index + 1
      const selected = selectedId === note.id
      const { cx, cy, radius, strokeWidth, fontSize, region } = getImageAnnotationNoteGeometry(note, imageWidth, imageHeight)
      return <g key={note.id} className={`image-annotation-notes-layer__note${selected ? ' is-selected' : ''}`}>
        {region ? <rect
          className="image-annotation-notes-layer__region"
          {...region}
          fill="none"
          stroke={imageAnnotationNoteStyle.fill}
          strokeWidth={strokeWidth * (selected ? 1.6 : 1)}
        /> : null}
        <g
          className="image-annotation-notes-layer__badge"
          role="button"
          tabIndex={0}
          aria-label={`图中批注 ${number}`}
          aria-pressed={selected}
          data-image-annotation-note-id={note.id}
          onClick={event => {
            event.stopPropagation()
            onSelect(note.id)
          }}
          onDoubleClick={event => event.stopPropagation()}
          onKeyDown={event => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            event.stopPropagation()
            if (!event.repeat) onSelect(note.id)
          }}
        >
          <circle
            className="image-annotation-notes-layer__badge-ring"
            cx={cx} cy={cy} r={radius + strokeWidth * 1.5}
            fill="none" stroke="#ffffff" strokeWidth={strokeWidth}
          />
          <circle
            cx={cx} cy={cy} r={radius}
            fill={imageAnnotationNoteStyle.fill}
            stroke={imageAnnotationNoteStyle.stroke}
            strokeWidth={strokeWidth}
          />
          <text
            x={cx} y={cy}
            fill={imageAnnotationNoteStyle.text}
            fontFamily={imageAnnotationNoteStyle.fontFamily}
            fontWeight={imageAnnotationNoteStyle.fontWeight}
            fontSize={fontSize}
            textAnchor="middle"
            dominantBaseline="central"
          >{number}</text>
        </g>
      </g>
    })}
  </svg>
}
