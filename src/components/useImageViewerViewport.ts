import { useEffect, useRef, useState, type PointerEvent, type WheelEvent } from 'react'

const fittedView = { x: 0, y: 0, zoom: 1 }

export function useImageViewerViewport() {
  const frameRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const pictureRef = useRef<HTMLDivElement>(null)
  const view = useRef(fittedView)
  const pendingFrame = useRef<number | null>(null)
  const drag = useRef<{ pointerId: number; x: number; y: number } | null>(null)
  // Only a zoom change affects React controls (e.g. annotation handle size).
  const [zoom, setZoom] = useState(1)

  useEffect(() => {
    const frame = frameRef.current
    // React's delegated wheel listener is passive. Cancel browser scrolling here
    // while letting the annotation tools consume their wheel gestures in React.
    const preventScroll = (event: globalThis.WheelEvent) => event.preventDefault()
    frame?.addEventListener('wheel', preventScroll, { passive: false })
    return () => {
      frame?.removeEventListener('wheel', preventScroll)
      if (pendingFrame.current !== null) window.cancelAnimationFrame(pendingFrame.current)
      pendingFrame.current = null
    }
  }, [])

  function paint() {
    pendingFrame.current = null
    const picture = pictureRef.current
    const { x, y, zoom } = view.current
    if (picture) picture.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`
  }

  function schedulePaint() {
    if (pendingFrame.current === null) pendingFrame.current = window.requestAnimationFrame(paint)
  }

  function flushBeforeMeasure() {
    if (pendingFrame.current === null) return
    window.cancelAnimationFrame(pendingFrame.current)
    paint()
  }

  function panBy(dx: number, dy: number) {
    if (!dx && !dy) return
    const current = view.current
    view.current = { ...current, x: current.x + dx, y: current.y + dy }
    schedulePaint()
  }

  function stopDrag() {
    drag.current = null
  }

  function reset() {
    stopDrag()
    view.current = fittedView
    setZoom(1)
    schedulePaint()
  }

  function onWheel(event: WheelEvent) {
    const stage = stageRef.current
    if (!stage || !event.deltaY) return
    const current = view.current
    const nextZoom = Math.min(8, Math.max(1, current.zoom * (event.deltaY > 0 ? 0.92 : 1.08)))
    if (nextZoom === current.zoom) return
    if (nextZoom === 1) {
      reset()
      return
    }
    const bounds = stage.getBoundingClientRect()
    const x = event.clientX - bounds.left - bounds.width / 2
    const y = event.clientY - bounds.top - bounds.height / 2
    const ratio = nextZoom / current.zoom
    view.current = { x: x + (current.x - x) * ratio, y: y + (current.y - y) * ratio, zoom: nextZoom }
    setZoom(nextZoom)
    schedulePaint()
  }

  function onPointerDown(event: PointerEvent<HTMLImageElement>) {
    if (view.current.zoom <= 1 || event.button !== 0 || drag.current) return
    event.preventDefault()
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  function onPointerMove(event: PointerEvent) {
    const active = drag.current
    if (!active || active.pointerId !== event.pointerId) return
    panBy(event.clientX - active.x, event.clientY - active.y)
    active.x = event.clientX
    active.y = event.clientY
  }

  function onPointerUp(event: PointerEvent) {
    if (drag.current?.pointerId !== event.pointerId) return
    onPointerMove(event)
    stopDrag()
  }

  function onPointerCancel(event: PointerEvent) {
    if (drag.current?.pointerId === event.pointerId) stopDrag()
  }

  return { frameRef, stageRef, pictureRef, zoom, panBy, flushBeforeMeasure, stopDrag, reset,
    onWheel, onPointerDown, onPointerMove, onPointerUp, onPointerCancel }
}
