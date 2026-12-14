import type { StoredFlowProjectSnapshot } from './flowStorage'

export type UnportableAssetReference = {
  boardId: string
  nodeId: string
  nodeType: 'image' | 'video' | 'audio' | 'file'
  sourceField: 'imageSrc' | 'posterSrc' | 'audioSrc' | 'fileSrc' | 'missing-assetId'
}

export function findUnportableAssetReferences(
  project: Pick<StoredFlowProjectSnapshot, 'boards'>,
): UnportableAssetReference[] {
  const issues: UnportableAssetReference[] = []

  for (const board of project.boards) {
    for (const node of board.document.nodes) {
      const data = node.data as Record<string, unknown>
      const assetId = typeof data.assetId === 'string' ? data.assetId.trim() : ''

      if (node.type === 'imageNode' && !assetId && typeof data.imageSrc === 'string' && data.imageSrc.trim()) {
        issues.push({
          boardId: board.document.id,
          nodeId: node.id,
          nodeType: 'image',
          sourceField: 'imageSrc',
        })
      } else if (node.type === 'videoNode' && !assetId) {
        issues.push({
          boardId: board.document.id,
          nodeId: node.id,
          nodeType: 'video',
          sourceField: typeof data.posterSrc === 'string' && data.posterSrc.trim()
            ? 'posterSrc'
            : 'missing-assetId',
        })
      } else if (node.type === 'audioNode' && !assetId && typeof data.audioSrc === 'string' && data.audioSrc.trim()) {
        issues.push({
          boardId: board.document.id,
          nodeId: node.id,
          nodeType: 'audio',
          sourceField: 'audioSrc',
        })
      } else if ((node.type === 'fileNode' || node.type === 'attachmentNode') && !assetId) {
        issues.push({
          boardId: board.document.id,
          nodeId: node.id,
          nodeType: 'file',
          sourceField: typeof data.fileSrc === 'string' && data.fileSrc.trim() ? 'fileSrc' : 'missing-assetId',
        })
      }
    }
  }

  return issues
}

export function formatUnportableAssetWarning(issues: UnportableAssetReference[]) {
  const counts = issues.reduce<Record<UnportableAssetReference['nodeType'], number>>(
    (result, issue) => ({
      ...result,
      [issue.nodeType]: result[issue.nodeType] + 1,
    }),
    { image: 0, video: 0, audio: 0, file: 0 },
  )
  const labels = [
    counts.image ? `${counts.image} 个图片节点` : '',
    counts.video ? `${counts.video} 个视频节点` : '',
    counts.audio ? `${counts.audio} 个音频节点` : '',
    counts.file ? `${counts.file} 个文件节点` : '',
  ].filter(Boolean)

  return `项目包含无法打包的媒体引用（${labels.join('、')}）。这些节点没有可复制的 assetId，首次正式保存或另存为已停止；请重新导入对应媒体后再保存。`
}
