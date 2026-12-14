import { AudioProductionNode } from './AudioProductionNode'
import { VideoGenerationNode } from './VideoGenerationNode'
import { AudioNode } from './AudioNode'
import { EditableTextNode } from './EditableTextNode'
import { GroupFrameNode } from './GroupFrameNode'
import { ImageNode } from './ImageNode'
import { BoardReferenceNode } from './BoardReferenceNode'
import { CodexNode } from './CodexNode'
import { VideoNode } from './VideoNode'
import { DiagramNode } from './DiagramNode'

export const flowNodeTypes = Object.freeze({
  editableText: EditableTextNode,
  audioNode: AudioNode,
  audioProduction: AudioProductionNode,
  imageNode: ImageNode,
  videoNode: VideoNode,
  videoGeneration: VideoGenerationNode,
  codexNode: CodexNode,
  boardReference: BoardReferenceNode,
  groupFrame: GroupFrameNode,
  diagramNode: DiagramNode,
})

export const flowEdgeTypes = Object.freeze({})

export const flowDefaultEdgeOptions = Object.freeze({
  style: {
    stroke: '#434a54',
    strokeWidth: 2.4,
  },
  type: 'default' as const,
  labelBgPadding: [8, 4] as [number, number],
  labelBgBorderRadius: 6,
})

export const flowProOptions = Object.freeze({ hideAttribution: true })
