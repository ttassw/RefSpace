import { memo } from 'react'
import { Handle, Position, type NodeProps } from 'reactflow'
import { audioProductionLabels, type AudioProductionNodeData } from '../lib/audioProductionTypes'
import './audio-production.css'

function AudioProductionNodeComponent({ data }: NodeProps<AudioProductionNodeData>) {
  return <div className="audio-production-node">
    <Handle position={Position.Left} type="target" id="left-target" />
    <Handle position={Position.Right} type="source" id="right-source" />
    <div className="audio-production-node__drag" title={data.title}>♫ {data.title}</div>
    <button className="audio-production-node__open nodrag nopan" type="button" onClick={event => { event.stopPropagation(); data.onOpen?.() }}>
      <span>{audioProductionLabels[data.kind]}</span>
      <small>{data.job?.status === 'queued' || data.job?.status === 'running' ? '有任务待查询' : `${data.candidates.length} 个候选音频`}</small>
      <span>打开制作窗口 ↗</span>
    </button>
  </div>
}
export const AudioProductionNode = memo(AudioProductionNodeComponent)
