import { memo } from 'react'
import { Handle, Position, type NodeProps } from 'reactflow'
import { normalizeVideoGeneration, type VideoGenerationData } from '../lib/jimengGeneration'
import './video-generation.css'

const labels: Record<string, string> = { preparing: '准备素材', quoted: '等待确认', submitted: '已提交', running: '正在生成', succeeded: '生成完成', failed: '生成失败', unknown: '等待查询确认' }
export const VideoGenerationNode = memo(function VideoGenerationNode({ data, selected }: NodeProps<VideoGenerationData>) {
  const stored = normalizeVideoGeneration(data)
  const latest = stored.jobs.at(-1)
  return <div className={`video-generation-node${selected ? ' video-generation-node--selected' : ''}`}>
    <Handle position={Position.Left} type="target" id="left-target" />
    <Handle position={Position.Right} type="source" id="right-source" />
    <div className="video-generation-node__title">{stored.title}</div>
    <div className="video-generation-node__screen"><strong>{latest ? labels[latest.state] : '视频生成'}</strong><span>{latest?.error || '连接文本与图片，选中此节点编辑'}</span></div>
  </div>
})
