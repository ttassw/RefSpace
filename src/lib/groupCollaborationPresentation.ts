import type { Node } from 'reactflow'
import type { StoredNodeData } from './flowStorage'

export function describeCollaborationGroups(nodes: Array<Node<StoredNodeData>>) {
  const byId = new Map(nodes.map(node => [node.id, node]))
  const memberCounts = new Map<string, number>()
  for (const node of nodes) {
    const visited = new Set([node.id])
    let parentId = node.parentNode
    while (parentId && !visited.has(parentId)) {
      visited.add(parentId)
      const parent = byId.get(parentId)
      if (!parent) break
      if (parent.type === 'groupFrame') memberCounts.set(parentId, (memberCounts.get(parentId) ?? 0) + 1)
      parentId = parent.parentNode
    }
  }
  return nodes.filter(node => node.type === 'groupFrame').map(node => {
    const data = node.data as { title?: string; aiProtected?: boolean }
    let protectedByAncestor = false
    const parentTitles: string[] = []
    const visited = new Set([node.id])
    let parentId = node.parentNode
    while (parentId && !visited.has(parentId)) {
      visited.add(parentId)
      const parent = byId.get(parentId)
      if (!parent) break
      if (parent.type === 'groupFrame') {
        const parentData = parent.data as { title?: string; aiProtected?: boolean }
        protectedByAncestor ||= parentData.aiProtected === true
        parentTitles.unshift(parentData.title?.trim() || '未命名分组')
      }
      parentId = parent.parentNode
    }
    return {
      id: node.id,
      title: data.title?.trim() || '未命名分组',
      parentTitles,
      memberCount: memberCounts.get(node.id) ?? 0,
      protected: data.aiProtected === true,
      protectedByAncestor,
    }
  })
}

