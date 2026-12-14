import { memo, useRef, useState } from 'react'
import { Handle, Position, type NodeProps } from 'reactflow'
import { useCanvasOverviewMode } from './canvasDetailStore'
import { useVerifyNodeRenderDuringDrag } from './dragRenderVerification'
import type { DiagramDocument } from '../lib/diagramDocument'
import type { DiagramNodeKind } from '../lib/flowStorage'
import './diagram-node.css'

export type DiagramNodeData = {
  title: string
  kind: DiagramNodeKind
  document?: DiagramDocument
  onOpenDocument?: () => void
  onTitleChange: (value: string) => void
  onEditStart?: () => void
  onEditEnd?: () => void
  readOnly?: boolean
}

const kindLabels: Record<DiagramNodeKind, string> = {
  terminal: '起止',
  process: '步骤 / 服务',
  decision: '判断',
  data: '数据',
}

export const DiagramNode = memo(function DiagramNode({ id, data, selected }: NodeProps<DiagramNodeData>) {
  const overview = useCanvasOverviewMode()
  const [editing, setEditing] = useState(false)
  const composingRef = useRef(false)
  const pendingBlurRef = useRef(false)
  const compact = overview && !selected && !editing
  useVerifyNodeRenderDuringDrag(id, 'DiagramNode')
  return (
    <div className={`diagram-node diagram-node--${data.kind}${selected ? ' diagram-node--selected' : ''}${compact ? ' diagram-node--overview' : ''}`}>
      {data.kind === 'decision' ? (
        <svg className="diagram-node__shape diagram-node__diamond" viewBox="0 0 190 118" preserveAspectRatio="none" aria-hidden="true">
          <polygon points="95,2 188,59 95,116 2,59" vectorEffect="non-scaling-stroke" />
        </svg>
      ) : <div className="diagram-node__shape" />}
      <div className="diagram-node__content">
        {compact ? <span className="diagram-node__title diagram-node__title--preview" title={data.title}>{data.title}</span> : <input
          aria-label={`${kindLabels[data.kind]}名称`}
          className="diagram-node__title nodrag nopan"
          maxLength={80}
          onBlur={() => {
            if (composingRef.current) { pendingBlurRef.current = true; return }
            setEditing(false); data.onEditEnd?.()
          }}
          onChange={(event) => data.onTitleChange(event.target.value)}
          onFocus={() => { pendingBlurRef.current = false; setEditing(true); data.onEditStart?.() }}
          onCompositionStart={() => { composingRef.current = true; setEditing(true) }}
          onCompositionEnd={event => {
            composingRef.current = false
            if (pendingBlurRef.current) {
              pendingBlurRef.current = false
              data.onTitleChange(event.currentTarget.value)
              setEditing(false); data.onEditEnd?.()
            }
          }}
          readOnly={data.readOnly}
          title={data.title}
          value={data.title}
        />}
      </div>
      {!compact || data.readOnly ? <button className="diagram-node__expand nodrag nopan" type="button" aria-label={`展开${data.title}文档`} title="打开节点说明"
        onClick={(event) => { event.stopPropagation(); data.onOpenDocument?.() }}>
        <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
          <path d="M6 2.5h6l3.5 3.5v11.5H4.5v-15H6ZM12 2.5V6h3.5M7 9h6M7 12h6" />
        </svg>
      </button> : null}
      <Handle id="top-target" position={Position.Top} type="target" />
      <Handle id="left-target" position={Position.Left} type="target" />
      <Handle id="bottom-source" position={Position.Bottom} type="source" />
      <Handle id="right-source" position={Position.Right} type="source" />
    </div>
  )
})
