export type AnytypeFlowBinding = {
  syncEnabled: boolean
  spaceId: string
  objectId?: string
  lastSyncedAt?: string
}

const defaultBinding: AnytypeFlowBinding = {
  syncEnabled: false,
  spaceId: '',
}

function getStorageKey(flowId: string) {
  return `role-flow:anytype:${flowId}`
}

export function readAnytypeFlowBinding(flowId: string): AnytypeFlowBinding {
  const rawBinding = localStorage.getItem(getStorageKey(flowId))

  if (!rawBinding) {
    return defaultBinding
  }

  try {
    const parsedBinding = JSON.parse(rawBinding) as Partial<AnytypeFlowBinding>
    return {
      syncEnabled: parsedBinding.syncEnabled ?? false,
      spaceId: parsedBinding.spaceId ?? '',
      objectId: parsedBinding.objectId,
      lastSyncedAt: parsedBinding.lastSyncedAt,
    }
  } catch {
    return defaultBinding
  }
}

export function writeAnytypeFlowBinding(flowId: string, binding: AnytypeFlowBinding) {
  localStorage.setItem(getStorageKey(flowId), JSON.stringify(binding))
}
