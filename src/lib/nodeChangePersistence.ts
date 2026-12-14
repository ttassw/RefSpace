import type { EdgeChange, NodeChange } from 'reactflow'

export function isPersistentNodeMutationChange(change: NodeChange): boolean {
  return (
    change.type === 'add' ||
    change.type === 'remove' ||
    change.type === 'position' ||
    (change.type === 'dimensions' && change.resizing === false) ||
    change.type === 'reset'
  )
}

export function hasPersistentNodeMutation(changes: NodeChange[]): boolean {
  return changes.some(isPersistentNodeMutationChange)
}

export function isPersistentEdgeMutationChange(change: EdgeChange): boolean {
  return change.type !== 'select'
}

export function hasPersistentEdgeMutation(changes: EdgeChange[]): boolean {
  return changes.some(isPersistentEdgeMutationChange)
}
