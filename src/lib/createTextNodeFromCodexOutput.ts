import { nanoid } from 'nanoid'
import type { Edge, Node } from 'reactflow'
import type { StoredEditableNodeData } from './flowStorage'

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function plainTextToHtml(value: string) {
  const lines = value.split(/\r?\n/)

  if (lines.length === 0) {
    return '<div><br></div>'
  }

  return lines
    .map((line) => line.length > 0 ? `<div>${escapeHtml(line)}</div>` : '<div><br></div>')
    .join('')
}

export function buildCodexOutputTextNode(params: {
  sourceNodeId: string
  sourcePosition: { x: number; y: number }
  title: string
  content: string
  offset?: { x: number; y: number }
}): {
  node: Node<StoredEditableNodeData>
  edge: Edge
} {
  const outputNodeId = nanoid(8)
  const offset = params.offset ?? { x: 420, y: 0 }
  const contentHtml = plainTextToHtml(params.content)

  return {
    node: {
      id: outputNodeId,
      type: 'editableText',
      position: {
        x: params.sourcePosition.x + offset.x,
        y: params.sourcePosition.y + offset.y,
      },
      selected: true,
      data: {
        title: params.title,
        contentHtml,
        promptBlocks: [
          {
            id: `block-${nanoid(8)}`,
            contentHtml,
          },
        ],
        tone: 'frost',
      },
    },
    edge: {
      id: `${params.sourceNodeId}-${outputNodeId}`,
      source: params.sourceNodeId,
      sourceHandle: 'right-source',
      target: outputNodeId,
      targetHandle: 'left-target',
      type: 'default',
    },
  }
}
