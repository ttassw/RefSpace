import { memo, type ChangeEvent } from 'react'
import { Handle, Position, type NodeProps } from 'reactflow'
import {
  CODEX_NODE_MODES,
  CODEX_NODE_OUTPUT_TYPES,
  type CodexNodeData,
  type CodexNodeMode,
  type CodexNodeOutputType,
} from '../lib/codexNodeTypes'
import { useVerifyNodeRenderDuringDrag } from './dragRenderVerification'

function formatModeLabel(mode: CodexNodeMode) {
  return mode.replaceAll('_', ' ')
}

function formatOutputTypeLabel(outputType: CodexNodeOutputType) {
  return outputType.replaceAll('_', ' ')
}

function CodexNodeComponent({ data, id }: NodeProps<CodexNodeData>) {
  useVerifyNodeRenderDuringDrag(id, 'CodexNode')
  const isRunning = data.status === 'running'
  const canEdit = !!data.onDataChange && !isRunning
  const canRun = !!data.onRun && !isRunning

  function handleTitleChange(event: ChangeEvent<HTMLInputElement>) {
    data.onDataChange?.({ title: event.target.value })
  }

  function handleInstructionChange(event: ChangeEvent<HTMLTextAreaElement>) {
    data.onDataChange?.({ instruction: event.target.value })
  }

  function handleModeChange(event: ChangeEvent<HTMLSelectElement>) {
    data.onDataChange?.({ mode: event.target.value as CodexNodeMode })
  }

  function handleOutputTypeChange(event: ChangeEvent<HTMLSelectElement>) {
    data.onDataChange?.({ outputType: event.target.value as CodexNodeOutputType })
  }

  return (
    <div className={`editable-node codex-node codex-node--${data.status}`}>
      <Handle className="editable-node__target editable-node__target--left" id="left-target" position={Position.Left} type="target" />
      <Handle className="editable-node__target editable-node__target--right" id="right-target" position={Position.Right} type="target" />
      <Handle className="editable-node__target editable-node__target--top" id="top-target" position={Position.Top} type="target" />
      <Handle className="editable-node__target editable-node__target--bottom" id="bottom-target" position={Position.Bottom} type="target" />

      <Handle className="editable-node__action editable-node__action--left" id="left-source" position={Position.Left} type="source" />
      <Handle className="editable-node__action editable-node__action--right" id="right-source" position={Position.Right} type="source" />
      <Handle className="editable-node__action editable-node__action--top" id="top-source" position={Position.Top} type="source" />
      <Handle className="editable-node__action editable-node__action--bottom" id="bottom-source" position={Position.Bottom} type="source" />

      <input
        className="codex-node__title nodrag nopan"
        disabled={!canEdit}
        onChange={handleTitleChange}
        value={data.title}
      />

      <label className="codex-node__field">
        <span>Instruction</span>
        <textarea
          className="codex-node__textarea nodrag nopan"
          disabled={!canEdit}
          onChange={handleInstructionChange}
          placeholder="Describe what this node should generate."
          value={data.instruction}
        />
      </label>

      <label className="codex-node__field">
        <span>Mode</span>
        <select className="codex-node__select nodrag nopan" disabled={!canEdit} onChange={handleModeChange} value={data.mode}>
          {CODEX_NODE_MODES.map((mode) => (
            <option key={mode} value={mode}>
              {formatModeLabel(mode)}
            </option>
          ))}
        </select>
      </label>

      <label className="codex-node__field">
        <span>Output</span>
        <select className="codex-node__select nodrag nopan" disabled={!canEdit} onChange={handleOutputTypeChange} value={data.outputType}>
          {CODEX_NODE_OUTPUT_TYPES.map((outputType) => (
            <option key={outputType} value={outputType}>
              {formatOutputTypeLabel(outputType)}
            </option>
          ))}
        </select>
      </label>

      <div className="codex-node__meta">
        <span className="codex-node__status">{data.status}</span>
        {data.lastRunAt ? <span>{new Date(data.lastRunAt).toLocaleString()}</span> : <span>Not run yet</span>}
      </div>

      {data.lastOutputNodeIds.length > 0 ? (
        <p className="codex-node__outputs">{`Outputs: ${data.lastOutputNodeIds.length}`}</p>
      ) : null}

      {data.status === 'failed' && data.error ? <p className="codex-node__error">{data.error}</p> : null}

      <button className="codex-node__run nodrag nopan" disabled={!canRun} onClick={() => data.onRun?.()} type="button">
        {isRunning ? 'Running...' : 'Run'}
      </button>
    </div>
  )
}

function areCodexNodePropsEqual(prev: NodeProps<CodexNodeData>, next: NodeProps<CodexNodeData>) {
  return prev.id === next.id && prev.selected === next.selected && prev.data === next.data
}

export const CodexNode = memo(CodexNodeComponent, areCodexNodePropsEqual)
