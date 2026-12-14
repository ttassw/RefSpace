import { memo, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { Handle, Position, type NodeProps } from 'reactflow'
import { useVerifyNodeRenderDuringDrag } from './dragRenderVerification'
import { DiagramShapeIcon } from './DiagramShapeIcon'
import type { DiagramNodeKind } from '../lib/flowStorage'

const groupFillOptions = [
  '#dfe5ea',
  '#d9e4ef',
  '#dce7dd',
  '#e9dfd4',
  '#e8ddd9',
  '#e1dced',
] as const

export type GroupFrameNodeData = {
  title: string
  aiProtected?: boolean
  diagram?: boolean
  fill?: string
  collapsed?: boolean
  expandedWidth?: number
  expandedHeight?: number
  readOnly?: boolean
  onTitleChange?: (nextValue: string) => void
  onFillChange?: (nextValue: string) => void
  onToggleCollapse?: () => void
  onAddDiagramNode?: (kind: DiagramNodeKind) => void
}

function hexToRgba(value: string, alpha: number) {
  const normalized = value.replace('#', '')

  if (normalized.length !== 6) {
    return `rgba(243, 245, 247, ${alpha})`
  }

  const red = Number.parseInt(normalized.slice(0, 2), 16)
  const green = Number.parseInt(normalized.slice(2, 4), 16)
  const blue = Number.parseInt(normalized.slice(4, 6), 16)

  return `rgba(${red}, ${green}, ${blue}, ${alpha})`
}

function GroupFrameNodeComponent({ id, data, selected }: NodeProps<GroupFrameNodeData>) {
  const isComposingRef = useRef(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const [isEditing, setIsEditing] = useState(false)
  const [draftTitle, setDraftTitle] = useState(data.title)
  const [isPaletteVisible, setIsPaletteVisible] = useState(false)
  useVerifyNodeRenderDuringDrag(id, 'GroupFrameNode')

  useEffect(() => {
    if (!isPaletteVisible) {
      return
    }

    function handlePointerDown(event: MouseEvent) {
      const target = event.target

      if (!(target instanceof Node)) {
        return
      }

      if (rootRef.current?.contains(target)) {
        return
      }

      setIsPaletteVisible(false)
    }

    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [isPaletteVisible])

  function commitTitle(nextTitle = draftTitle) {
    if (nextTitle !== data.title) {
      data.onTitleChange?.(nextTitle)
    }
  }

  function handleDoubleClick() {
    if (data.readOnly) {
      return
    }

    setDraftTitle(data.title)
    setIsEditing(true)
  }

  function handleBlur() {
    commitTitle()
    setIsEditing(false)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault()
      commitTitle()
      setIsEditing(false)
    }
  }

  const fill = data.fill ?? '#dfe5ea'
  const colorStyle = {
    '--group-fill': fill,
    '--group-fill-bg': hexToRgba(fill, 0.9),
    '--group-fill-strong': hexToRgba(fill, 0.98),
    '--group-fill-soft': hexToRgba(fill, 0.97),
    '--group-fill-border': hexToRgba(fill, 0.28),
  } as CSSProperties

  return (
    <div
      className={`group-frame${selected ? ' group-frame--selected' : ''}${data.collapsed ? ' group-frame--collapsed' : ''}`}
      onDoubleClick={() => {
        if (data.readOnly) {
          return
        }

        setIsPaletteVisible(true)
      }}
      ref={rootRef}
    >
      <Handle className="editable-node__target editable-node__target--left" id="left-target" isConnectable={false} position={Position.Left} type="target" />
      <Handle className="editable-node__target editable-node__target--right" id="right-target" isConnectable={false} position={Position.Right} type="target" />
      <Handle className="editable-node__target editable-node__target--top" id="top-target" isConnectable={false} position={Position.Top} type="target" />
      <Handle className="editable-node__target editable-node__target--bottom" id="bottom-target" isConnectable={false} position={Position.Bottom} type="target" />

      <Handle className="editable-node__action editable-node__action--left" id="left-source" isConnectable={false} position={Position.Left} type="source" />
      <Handle className="editable-node__action editable-node__action--right" id="right-source" isConnectable={false} position={Position.Right} type="source" />
      <Handle className="editable-node__action editable-node__action--top" id="top-source" isConnectable={false} position={Position.Top} type="source" />
      <Handle className="editable-node__action editable-node__action--bottom" id="bottom-source" isConnectable={false} position={Position.Bottom} type="source" />

      <div className="group-frame__drag-handle" />
      <div className="group-frame__body" style={colorStyle} />

      <div className="group-frame__header" style={colorStyle}>
        <div className="group-frame__title-anchor">
          {isEditing && !data.readOnly ? (
            <input
              autoFocus
              className="group-frame__title group-frame__title--editing nodrag nopan"
              onBlur={handleBlur}
              onChange={(event) => {
                const nextTitle = event.target.value
                setDraftTitle(nextTitle)

                if (!isComposingRef.current) {
                  commitTitle(nextTitle)
                }
              }}
              onCompositionEnd={(event) => {
                isComposingRef.current = false
                const nextTitle = event.currentTarget.value
                setDraftTitle(nextTitle)
                commitTitle(nextTitle)
              }}
              onCompositionStart={() => {
                isComposingRef.current = true
              }}
              onKeyDown={handleKeyDown}
              style={colorStyle}
              value={draftTitle}
            />
          ) : (
            <button
              className="group-frame__title nodrag nopan"
              onDoubleClick={(event) => {
                event.stopPropagation()
                handleDoubleClick()
              }}
              style={colorStyle}
              type="button"
            >
              {data.title || '新分组'}
              {data.aiProtected ? <span className="ai-protected-badge" title="AI工具不能修改此组及其成员，人工仍可编辑">AI保护</span> : null}
            </button>
          )}
        </div>
      </div>

      {data.diagram && !data.collapsed ? (
        <div className="group-frame__diagram-tools nodrag nopan" role="toolbar" aria-label="流程架构图工具">
          <span>添加图元</span>
          {([
            ['terminal', '起止'],
            ['process', '步骤 / 服务'],
            ['decision', '判断'],
            ['data', '数据'],
          ] as const).map(([kind, label]) => (
            <button aria-label={`添加${label}图元`} title={label} disabled={data.readOnly} key={kind} onClick={() => data.onAddDiagramNode?.(kind)} type="button"><DiagramShapeIcon kind={kind} /></button>
          ))}
          <span className="group-frame__diagram-help" title="拖动节点边缘的连接点来连线" aria-label="拖动节点边缘的连接点来连线" tabIndex={0}>?</span>
        </div>
      ) : null}

      {!data.readOnly ? (
        <div className="group-frame__actions" style={colorStyle}>
          <button
            aria-label={data.collapsed ? '展开分组' : '收起分组'}
            title={data.collapsed ? '展开分组' : '收起分组'}
            className="group-frame__collapse nodrag nopan"
            onClick={(event) => {
              event.preventDefault()
              event.stopPropagation()
              setIsPaletteVisible(false)
              data.onToggleCollapse?.()
            }}
            type="button"
          >
            {data.collapsed ? '+' : '−'}
          </button>
          <button
            aria-label="分组颜色"
            aria-expanded={isPaletteVisible}
            title="分组颜色"
            className="group-frame__color-toggle nodrag nopan"
            onClick={(event) => {
              event.preventDefault()
              event.stopPropagation()
              setIsPaletteVisible((current) => !current)
            }}
            type="button"
          >
            <span className="group-frame__color-dot" style={{ backgroundColor: fill }} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {!data.readOnly && isPaletteVisible ? (
        <div className="group-frame__palette nodrag nopan">
          {groupFillOptions.map((fillOption) => (
            <button
              className={`group-frame__swatch${(data.fill ?? '#dfe5ea') === fillOption ? ' group-frame__swatch--active' : ''}`}
              aria-label={`选择分组颜色 ${fillOption}`}
              key={fillOption}
              onClick={(event) => {
                event.preventDefault()
                event.stopPropagation()
                data.onFillChange?.(fillOption)
                setIsPaletteVisible(false)
              }}
              style={{ backgroundColor: fillOption }}
              type="button"
            />
          ))}
        </div>
      ) : null}
    </div>
  )
}

function areGroupFrameNodePropsEqual(
  prev: NodeProps<GroupFrameNodeData>,
  next: NodeProps<GroupFrameNodeData>,
) {
  return (
    prev.id === next.id &&
    prev.selected === next.selected &&
    prev.data.title === next.data.title &&
    prev.data.aiProtected === next.data.aiProtected &&
    prev.data.fill === next.data.fill &&
    prev.data.collapsed === next.data.collapsed &&
    prev.data.expandedWidth === next.data.expandedWidth &&
    prev.data.expandedHeight === next.data.expandedHeight &&
    prev.data.readOnly === next.data.readOnly
  )
}

export const GroupFrameNode = memo(GroupFrameNodeComponent, areGroupFrameNodePropsEqual)
