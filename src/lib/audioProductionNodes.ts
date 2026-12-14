import type { Edge, Node, XYPosition } from 'reactflow'
import type { StoredNodeData } from './flowStorage'
import { normalizeAudioProduction, type AudioProductionData } from './audioProductionTypes'
import { fitAudioNodeSize } from './mediaNodeBuilders'

export function buildAudioCandidateOutput(source: Node<AudioProductionData>, candidateId: string, position: XYPosition): { node: Node<StoredNodeData>; edge: Edge; sourceData: AudioProductionData } | null {
  const data = normalizeAudioProduction(source.data)
  const candidate = data.candidates.find(item => item.id === candidateId)
  if (!candidate || candidate.publishedNodeId) return null
  const id = `audio-result-${source.id}-${candidate.id}`
  const size = fitAudioNodeSize()
  return {
    node: { id, type: 'audioNode', position: { x: position.x + 400, y: position.y + data.candidates.indexOf(candidate) * 40 }, style: size, selected: true,
      data: { title: candidate.fileName.replace(/\.[^.]+$/, '') || `${data.title} · 结果`, assetId: candidate.assetId, relativePath: candidate.relativePath, productionKind: candidate.kind, duration: candidate.duration, voiceId: candidate.voiceId, description: data.drafts[candidate.kind].prompt } },
    edge: { id: `audio-output-${id}`, source: source.id, sourceHandle: 'right-source', target: id, targetHandle: 'left-target' },
    sourceData: { ...data, candidates: data.candidates.map(item => item.id === candidate.id ? { ...item, publishedNodeId: id } : item) },
  }
}
