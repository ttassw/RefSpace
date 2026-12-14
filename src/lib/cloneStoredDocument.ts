import type { Node } from 'reactflow'
import { isNormalizedDiagramDocument } from './diagramDocument'
import type { StoredFlowDocument, StoredNodeData } from './flowStorage'

// Position changes and history snapshots can share immutable diagram bodies.
// All mutable node fields, including bodies that came directly from a file, stay detached.
export function cloneStoredNode(node: Node<StoredNodeData>): Node<StoredNodeData> {
  if (node.type === 'diagramNode' && node.data && 'document' in node.data && isNormalizedDiagramDocument(node.data.document)) {
    const { document, ...fields } = node.data
    const copy = structuredClone({ ...node, data: fields })
    return { ...copy, data: { ...copy.data, document } }
  }
  return structuredClone(node)
}

export function cloneStoredDocument(document: StoredFlowDocument): StoredFlowDocument {
  const { nodes, ...fields } = document
  return { ...structuredClone(fields), nodes: nodes.map(cloneStoredNode) }
}
