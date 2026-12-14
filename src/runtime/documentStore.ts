import type { WorkflowDocument } from './types'

type Listener = () => void

export type DocumentStoreSnapshot = {
  document: WorkflowDocument
}

export type DocumentStore = {
  getSnapshot: () => DocumentStoreSnapshot
  getDocument: () => WorkflowDocument
  setDocument: (document: WorkflowDocument) => void
  subscribe: (listener: Listener) => () => void
}

export function createDocumentStore(initialDocument: WorkflowDocument): DocumentStore {
  let snapshot: DocumentStoreSnapshot = {
    document: initialDocument,
  }
  const listeners = new Set<Listener>()

  function emit() {
    listeners.forEach((listener) => listener())
  }

  return {
    getSnapshot() {
      return snapshot
    },
    getDocument() {
      return snapshot.document
    },
    setDocument(document) {
      if (snapshot.document === document) {
        return
      }

      snapshot = { document }
      emit()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
