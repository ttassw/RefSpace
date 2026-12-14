import { memo, type MouseEvent } from 'react'
import { Handle, Position, type NodeProps } from 'reactflow'
import { useVerifyNodeRenderDuringDrag } from './dragRenderVerification'
import { useNodeVisualState } from './nodeVisualInteractionStore'

export type BoardReferenceNodeData = {
  title: string
  boardId: string
  canvasColor?: string
  onPreviewBoard?: () => void
  onOpenBoard?: () => void
  readOnly?: boolean
}

function BoardReferenceNodeComponent({ data, id }: NodeProps<BoardReferenceNodeData>) {
  useVerifyNodeRenderDuringDrag(id, 'BoardReferenceNode')
  const { connectionHint } = useNodeVisualState(id)

  function handlePreview(event: MouseEvent<HTMLButtonElement>) {
    event.stopPropagation()
    data.onPreviewBoard?.()
  }

  return (
    <div className={`board-node${connectionHint ? ' editable-node--connection-target' : ''}`}>
      <Handle className="editable-node__target editable-node__target--left" id="left-target" position={Position.Left} type="target" />
      <Handle className="editable-node__target editable-node__target--right" id="right-target" position={Position.Right} type="target" />
      <Handle className="editable-node__target editable-node__target--top" id="top-target" position={Position.Top} type="target" />
      <Handle className="editable-node__target editable-node__target--bottom" id="bottom-target" position={Position.Bottom} type="target" />

      <Handle className="editable-node__action editable-node__action--left" id="left-source" position={Position.Left} type="source" />
      <Handle className="editable-node__action editable-node__action--right" id="right-source" position={Position.Right} type="source" />
      <Handle className="editable-node__action editable-node__action--top" id="top-source" position={Position.Top} type="source" />
      <Handle className="editable-node__action editable-node__action--bottom" id="bottom-source" position={Position.Bottom} type="source" />

      <button
        className={`board-node__preview board-node__preview--${data.canvasColor ?? 'mist'} nodrag nopan`}
        onClick={handlePreview}
        type="button"
      >
        <div className="board-node__badge">画布</div>
        <div className="board-node__title">{data.title}</div>
      </button>
      <div className="board-node__footer">
        <span className="board-node__meta">{`ID · ${data.boardId}`}</span>
        <button
          className="board-node__open nodrag nopan"
          onClick={handlePreview}
          type="button"
        >
          预览
        </button>
      </div>
    </div>
  )
}

function areBoardReferenceNodePropsEqual(prev: NodeProps<BoardReferenceNodeData>, next: NodeProps<BoardReferenceNodeData>) {
  return (
    prev.data.title === next.data.title &&
    prev.data.boardId === next.data.boardId &&
    prev.data.canvasColor === next.data.canvasColor &&
    prev.data.readOnly === next.data.readOnly
  )
}

export const BoardReferenceNode = memo(BoardReferenceNodeComponent, areBoardReferenceNodePropsEqual)
