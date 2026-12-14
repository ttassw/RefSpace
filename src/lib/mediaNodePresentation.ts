import type { Node } from 'reactflow'

// Display preferences change only the rendered shell, never saved sizes or positions.
export function mediaNodePresentation<T extends Node>(node: T, hideTitle: boolean): T {
  if (!hideTitle || (node.type !== 'imageNode' && node.type !== 'videoNode')) return node
  const width = typeof node.style?.width === 'number' ? node.style.width : node.width
  const { naturalWidth, naturalHeight } = node.data
  if (!width || !Number.isFinite(naturalWidth) || !Number.isFinite(naturalHeight)
    || naturalWidth <= 0 || naturalHeight <= 0) return node
  const borderWidth = 3
  const height = Math.round(Math.max(1, width - borderWidth) * naturalHeight / naturalWidth + borderWidth)
  return { ...node, height, style: { ...node.style, height } }
}
