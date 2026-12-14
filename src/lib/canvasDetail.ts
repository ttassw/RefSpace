/** Only cross the detail boundary once per zoom gesture; avoid flicker around 50%. */
export function nextCanvasOverviewMode(current: boolean, zoom: number): boolean {
  if (!Number.isFinite(zoom) || zoom <= 0) return false
  return current ? zoom <= 0.55 : zoom < 0.45
}
