/** Keep layout writes out of ResizeObserver's delivery cycle. */
export function observeResizeInFrame(target: Element, onResize: () => void): () => void {
  let active = true
  let frame: number | null = null
  const observer = new ResizeObserver(() => {
    if (!active || frame !== null) return
    frame = window.requestAnimationFrame(() => {
      frame = null
      if (active) onResize()
    })
  })
  observer.observe(target)
  return () => {
    active = false
    observer.disconnect()
    if (frame !== null) window.cancelAnimationFrame(frame)
    frame = null
  }
}
