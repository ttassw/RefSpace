import { memo, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { nanoid } from 'nanoid'
import {
  defaultImageAnnotationMarkColor,
  getImageAnnotationGeometry,
  maxImageAnnotationMarks,
  maxImageAnnotationTextLength,
  type ImageAnnotationMark,
} from '../lib/imageAnnotations'
import './image-annotation-layer.css'

export type ImageAnnotationTool = 'select' | 'rectangle' | 'arrow' | 'text'

type LayerProps = {
  marks: readonly ImageAnnotationMark[]
  imageWidth: number
  imageHeight: number
  zoom?: number
  tool?: ImageAnnotationTool
  color?: string
  controlsHost?: HTMLElement | null
  onChange?: (marks: ImageAnnotationMark[]) => void
}
type Point = { x: number; y: number }
type RectangleMark = Extract<ImageAnnotationMark, { type: 'rectangle' }>
type TextMark = Extract<ImageAnnotationMark, { type: 'text' }>
type Drag = { pointerId: number; captureTarget: Element; start: Point } & (
  | { mode: 'move'; mark: ImageAnnotationMark }
  | { mode: 'create' | 'resize'; mark: Exclude<ImageAnnotationMark, TextMark>; anchor: Point; handle?: string }
)

function clamp(value: number, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value))
}

function pointAt(event: PointerEvent<SVGSVGElement>): Point {
  const bounds = event.currentTarget.getBoundingClientRect()
  return {
    x: clamp((event.clientX - bounds.left) / Math.max(bounds.width, 1)),
    y: clamp((event.clientY - bounds.top) / Math.max(bounds.height, 1)),
  }
}

function markIdAt(target: EventTarget | null) {
  return target instanceof Element ? target.closest('[data-annotation-id]')?.getAttribute('data-annotation-id') : null
}

function rectangleBetween(mark: RectangleMark, first: Point, second: Point): RectangleMark {
  return {
    ...mark,
    x: Math.min(first.x, second.x),
    y: Math.min(first.y, second.y),
    width: Math.abs(second.x - first.x),
    height: Math.abs(second.y - first.y),
  }
}

function moveMark(mark: ImageAnnotationMark, dx: number, dy: number): ImageAnnotationMark {
  if (mark.type === 'arrow') {
    const x = clamp(dx, -Math.min(mark.startX, mark.endX), 1 - Math.max(mark.startX, mark.endX))
    const y = clamp(dy, -Math.min(mark.startY, mark.endY), 1 - Math.max(mark.startY, mark.endY))
    return { ...mark, startX: mark.startX + x, startY: mark.startY + y, endX: mark.endX + x, endY: mark.endY + y }
  }
  const maxX = mark.type === 'rectangle' ? 1 - mark.width : 1
  const maxY = mark.type === 'rectangle' ? 1 - mark.height : 1
  return { ...mark, x: clamp(mark.x + dx, 0, maxX), y: clamp(mark.y + dy, 0, maxY) }
}

function adjustedMark(drag: Drag, point: Point): ImageAnnotationMark {
  if (drag.mode === 'move') return moveMark(drag.mark, point.x - drag.start.x, point.y - drag.start.y)
  if (drag.mark.type === 'rectangle') return rectangleBetween(drag.mark, drag.anchor, point)
  if (drag.handle === 'start') return { ...drag.mark, startX: point.x, startY: point.y }
  return { ...drag.mark, endX: point.x, endY: point.y }
}

function shapeHandles(mark: ImageAnnotationMark) {
  if (mark.type === 'text') return []
  if (mark.type === 'arrow') return [
    { name: 'start', x: mark.startX, y: mark.startY, anchor: { x: mark.endX, y: mark.endY } },
    { name: 'end', x: mark.endX, y: mark.endY, anchor: { x: mark.startX, y: mark.startY } },
  ]
  const right = mark.x + mark.width
  const bottom = mark.y + mark.height
  return [
    { name: 'top-left', x: mark.x, y: mark.y, anchor: { x: right, y: bottom } },
    { name: 'top-right', x: right, y: mark.y, anchor: { x: mark.x, y: bottom } },
    { name: 'bottom-left', x: mark.x, y: bottom, anchor: { x: right, y: mark.y } },
    { name: 'bottom-right', x: right, y: bottom, anchor: { x: mark.x, y: mark.y } },
  ]
}

const AnnotationGraphic = memo(function AnnotationGraphic({ mark, imageWidth, imageHeight, selectable }: {
  mark: ImageAnnotationMark; imageWidth: number; imageHeight: number; selectable: boolean
}) {
  const geometry = getImageAnnotationGeometry(mark, imageWidth, imageHeight)
  if (geometry.type === 'rectangle') {
    const { x, y, width, height, strokeWidth } = geometry
    return <>
      <rect x={x} y={y} width={width} height={height} fill="none" stroke={mark.color} strokeWidth={strokeWidth} />
      {selectable ? <rect x={x} y={y} width={width} height={height} fill="none" stroke="transparent"
        strokeWidth={strokeWidth * 3} pointerEvents="stroke" /> : null}
    </>
  }
  if (geometry.type === 'arrow') {
    const { startX, startY, endX, endY, head, strokeWidth } = geometry
    const line = { x1: startX, y1: startY, x2: endX, y2: endY }
    return <>
      <line {...line} stroke={mark.color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <polygon points={head.map(point => `${point.x},${point.y}`).join(' ')} fill={mark.color} />
      {selectable ? <line {...line} stroke="transparent" strokeWidth={strokeWidth * 3}
        strokeLinecap="round" pointerEvents="stroke" /> : null}
    </>
  }
  return <text fill={mark.color} stroke="black" strokeWidth={geometry.outlineWidth} strokeLinejoin="round"
    paintOrder="stroke" fontFamily={geometry.fontFamily} fontSize={geometry.fontSize} fontWeight={geometry.fontWeight}
    xmlSpace="preserve">
    {geometry.lines.map((line, index) => <tspan key={index} x={line.x} y={line.y}>{line.text}</tspan>)}
  </text>
})

function AnnotationTextDialog({ mark, onConfirm, onCancel }: {
  mark: TextMark; onConfirm: (text: string) => void; onCancel: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const textRef = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState(mark.text)

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (dialog.showModal) dialog.showModal()
    else dialog.setAttribute('open', '')
    textRef.current?.focus()
    textRef.current?.setSelectionRange(mark.text.length, mark.text.length)
    return () => {
      if (dialog.close) dialog.close()
      else dialog.removeAttribute('open')
    }
  }, [mark.text.length])

  return createPortal(<dialog
    ref={dialogRef} className="image-annotation-dialog" aria-label={mark.text ? '编辑标注文字' : '添加标注文字'}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); onCancel() }}
    onKeyDown={event => {
      event.stopPropagation()
      if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
        event.preventDefault()
        onCancel()
      }
    }}
    onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
  >
    <form onSubmit={event => { event.preventDefault(); if (text.trim()) onConfirm(text.trim()) }}>
      <label>
        标注文字
        <textarea ref={textRef} value={text} onChange={event => setText(event.target.value)} rows={3}
          maxLength={maxImageAnnotationTextLength} />
      </label>
      <div className="image-annotation-dialog__actions">
        <button type="button" className="secondary-button" onClick={onCancel}>取消</button>
        <button type="submit" className="secondary-button" disabled={!text.trim()}>确定</button>
      </div>
    </form>
  </dialog>, document.body)
}

function EditableAnnotationLayer({ marks, imageWidth, imageHeight, zoom = 1, tool = 'select',
  color = defaultImageAnnotationMarkColor, controlsHost, onChange }: LayerProps & { onChange: NonNullable<LayerProps['onChange']> }) {
  const svgRef = useRef<SVGSVGElement>(null)
  const dragRef = useRef<Drag | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [draft, setDraft] = useState<ImageAnnotationMark | null>(null)
  const [editingText, setEditingText] = useState<TextMark | null>(null)
  const [limitReached, setLimitReached] = useState(false)
  const displayMarks = !draft ? marks : marks.some(mark => mark.id === draft.id)
    ? marks.map(mark => mark.id === draft.id ? draft : mark)
    : [...marks, draft]
  const selected = displayMarks.find(mark => mark.id === selectedId)

  function apply(mark: ImageAnnotationMark) {
    if (marks.some(item => item.id === mark.id)) onChange(marks.map(item => item.id === mark.id ? mark : item))
    else if (marks.length < maxImageAnnotationMarks) onChange([...marks, mark])
  }

  function removeSelected() {
    if (!selected || dragRef.current) return
    onChange(marks.filter(mark => mark.id !== selected.id))
    setSelectedId(null)
    setLimitReached(false)
    svgRef.current?.focus()
  }

  function finishText() {
    setEditingText(null)
    svgRef.current?.focus()
  }

  function stopDrag() {
    const drag = dragRef.current
    dragRef.current = null
    setDraft(null)
    if (drag?.captureTarget.hasPointerCapture?.(drag.pointerId)) {
      drag.captureTarget.releasePointerCapture(drag.pointerId)
    }
  }

  function startDrag(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0 || dragRef.current) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.focus()
    const start = pointAt(event)
    // Capture the hit shape so a click (including a text double-click) stays on that shape.
    const captureTarget = event.target instanceof Element ? event.target : event.currentTarget
    const pointer = { pointerId: event.pointerId, captureTarget, start }
    let drag: Drag
    if (tool === 'select') {
      setLimitReached(false)
      const markId = markIdAt(captureTarget)
      const mark = marks.find(item => item.id === markId)
      setSelectedId(mark?.id ?? null)
      if (!mark) return
      const handle = captureTarget.getAttribute('data-annotation-handle')
      const anchor = shapeHandles(mark).find(item => item.name === handle)?.anchor
      if (anchor && mark.type !== 'text') drag = { ...pointer, mode: 'resize', mark, anchor, handle: handle ?? undefined }
      else drag = { ...pointer, mode: 'move', mark }
    } else {
      if (marks.length >= maxImageAnnotationMarks) { setLimitReached(true); return }
      setLimitReached(false)
      const id = nanoid()
      if (tool === 'text') {
        setEditingText({ type: 'text', id, color, ...start, text: '' })
        return
      }
      const mark = tool === 'rectangle'
        ? { type: tool, id, color, ...start, width: 0, height: 0 }
        : { type: tool, id, color, startX: start.x, startY: start.y, endX: start.x, endY: start.y }
      drag = { ...pointer, mode: 'create', mark, anchor: start }
      setSelectedId(id)
    }
    dragRef.current = drag
    captureTarget.setPointerCapture?.(event.pointerId)
  }

  function moveDrag(event: PointerEvent<SVGSVGElement>) {
    const drag = dragRef.current
    if (drag?.pointerId !== event.pointerId) return
    event.stopPropagation()
    setDraft(adjustedMark(drag, pointAt(event)))
  }

  function endDrag(event: PointerEvent<SVGSVGElement>) {
    const drag = dragRef.current
    if (drag?.pointerId !== event.pointerId) return
    event.stopPropagation()
    const point = pointAt(event)
    const bounds = event.currentTarget.getBoundingClientRect()
    const xDistance = Math.abs(point.x - drag.start.x) * bounds.width
    const yDistance = Math.abs(point.y - drag.start.y) * bounds.height
    const mark = adjustedMark(drag, point)
    stopDrag()
    if (drag.mode === 'create' && mark.type === 'rectangle' && (xDistance < 4 || yDistance < 4)) return
    if (drag.mode === 'create' && Math.hypot(xDistance, yDistance) < 4) return
    if (drag.mode !== 'create' && Math.hypot(xDistance, yDistance) < 1) return
    if (mark.type === 'rectangle' && (mark.width * bounds.width < 2 || mark.height * bounds.height < 2)) return
    if (mark.type === 'arrow' && Math.hypot((mark.endX - mark.startX) * bounds.width, (mark.endY - mark.startY) * bounds.height) < 2) return
    apply(mark)
  }

  function handleKey(event: KeyboardEvent<SVGSVGElement>) {
    if (event.key === 'Escape' && (dragRef.current || selectedId || limitReached)) {
      event.preventDefault()
      event.stopPropagation()
      stopDrag()
      setSelectedId(null)
      setLimitReached(false)
      return
    }
    if (!selected || dragRef.current || event.metaKey || event.ctrlKey || event.altKey) return
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      event.stopPropagation()
      removeSelected()
    } else if (event.key === 'Enter' && selected.type === 'text') {
      event.preventDefault()
      event.stopPropagation()
      setEditingText(selected)
    } else {
      const step = event.shiftKey ? 0.02 : 0.005
      const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
      const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
      if (dx || dy) {
        event.preventDefault()
        event.stopPropagation()
        apply(moveMark(selected, dx, dy))
      }
    }
  }

  const handleRadius = Math.max(imageWidth, imageHeight) * 0.007 / Math.max(zoom, 1)
  return <>
    <svg ref={svgRef} className={`image-annotation-layer image-annotation-layer--editable image-annotation-layer--${tool}`}
      viewBox={`0 0 ${imageWidth} ${imageHeight}`} preserveAspectRatio="none" tabIndex={0} aria-label="图片标注编辑区"
      onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag}
      onPointerCancel={event => { if (dragRef.current?.pointerId === event.pointerId) stopDrag() }}
      onLostPointerCapture={event => { if (dragRef.current?.pointerId === event.pointerId) stopDrag() }}
      onClick={event => event.stopPropagation()}
      onDoubleClick={event => {
        event.stopPropagation()
        if (tool !== 'select') return
        const hit = event.currentTarget.ownerDocument.elementFromPoint?.(event.clientX, event.clientY)
        const id = markIdAt(event.target) ?? (hit && event.currentTarget.contains(hit) ? markIdAt(hit) : null)
        const mark = marks.find(item => item.id === id)
        if (mark?.type === 'text') {
          setSelectedId(mark.id)
          setEditingText(mark)
        }
      }}
      onWheel={event => { if (dragRef.current) event.stopPropagation() }}
      onKeyDown={handleKey}
    >
      {displayMarks.map(mark => <g key={mark.id} data-annotation-id={mark.id} data-annotation-type={mark.type}
        tabIndex={tool === 'select' ? 0 : undefined} onFocus={() => setSelectedId(mark.id)}
        className={selectedId === mark.id ? 'image-annotation-layer__selected' : undefined}
        aria-label={mark.type === 'text' ? `文字标注：${mark.text}` : mark.type === 'rectangle' ? '矩形标注' : '箭头标注'}>
        <AnnotationGraphic mark={mark} imageWidth={imageWidth} imageHeight={imageHeight} selectable={tool === 'select'} />
        {tool === 'select' && selectedId === mark.id ? shapeHandles(mark).map(handle => <circle key={handle.name}
          className="image-annotation-layer__handle" data-annotation-handle={handle.name}
          cx={handle.x * imageWidth} cy={handle.y * imageHeight} r={handleRadius}
          vectorEffect="non-scaling-stroke" />) : null}
      </g>)}
    </svg>
    {editingText ? <AnnotationTextDialog mark={editingText} onCancel={finishText} onConfirm={text => {
      apply({ ...editingText, text })
      setSelectedId(editingText.id)
      finishText()
    }} /> : null}
    {!editingText && (limitReached || (selected && tool === 'select' && !draft)) ? createPortal(
      <div className={`image-annotation-selection${controlsHost ? '' : ' image-annotation-selection--floating'}`}
        onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
        {limitReached ? <span role="status">已达到标注数量上限</span> : null}
        {selected && tool === 'select' ? <>
          {selected.type === 'text' ? <button type="button" className="secondary-button image-viewer-overlay__annotation-button"
            onClick={() => setEditingText(selected)}>编辑文字</button> : null}
          <button type="button" className="secondary-button image-viewer-overlay__annotation-button" onClick={removeSelected}>删除标注</button>
        </> : null}
      </div>, controlsHost ?? document.body) : null}
  </>
}

export function ImageAnnotationLayer(props: LayerProps) {
  const { marks, imageWidth, imageHeight, onChange } = props
  if (!(imageWidth > 0 && imageHeight > 0)) return null
  if (onChange) return <EditableAnnotationLayer {...props} onChange={onChange} />
  if (marks.length === 0) return null
  return <svg className="image-annotation-layer" viewBox={`0 0 ${imageWidth} ${imageHeight}`}
    preserveAspectRatio="none" aria-hidden="true">
    {marks.map(mark => <AnnotationGraphic key={mark.id} mark={mark}
      imageWidth={imageWidth} imageHeight={imageHeight} selectable={false} />)}
  </svg>
}
