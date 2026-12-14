import { normalizeDiagramDocument, type DiagramDocument } from './diagramDocument'

// The editor and its owner compare the stored body, not DOM serialization or asset URLs.
export function diagramDocumentSignature(value: DiagramDocument | undefined) {
  return JSON.stringify(normalizeDiagramDocument(value))
}

export function diagramDocumentsMatch(left: DiagramDocument | undefined, right: DiagramDocument | undefined) {
  return diagramDocumentSignature(left) === diagramDocumentSignature(right)
}
