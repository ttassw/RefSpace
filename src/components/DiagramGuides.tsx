import { useViewport } from 'reactflow'
import type { DiagramGuide } from '../lib/diagramAlignment'

export function DiagramGuides({ guides }: { guides: DiagramGuide[] }) {
  const { x, y, zoom } = useViewport()
  return <svg className="diagram-guides" aria-hidden="true">
    {guides.map((guide) => guide.axis === 'x'
      ? <line key="x" x1={guide.value * zoom + x} x2={guide.value * zoom + x} y1={guide.start * zoom + y} y2={guide.end * zoom + y} />
      : <line key="y" y1={guide.value * zoom + y} y2={guide.value * zoom + y} x1={guide.start * zoom + x} x2={guide.end * zoom + x} />)}
  </svg>
}
