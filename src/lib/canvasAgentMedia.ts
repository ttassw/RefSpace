import { createImageAssetFromFile, getImageAsset, type StoredImageAssetRecord } from './imageAssetStorage'
import { createVideoAssetFromFile, getVideoAsset, type StoredVideoAssetRecord } from './videoAssetStorage'
import { createAudioAsset } from './audioAssetStorage'
import { fitImageNodeSize, fitVideoNodeSize, fitAudioNodeSize } from './mediaNodeBuilders'
import { normalizeDiagramDocument } from './diagramDocument'
import type { CanvasAgentState, CanvasInsert, PreparedCanvasMedia } from './canvasAgent'

function imageData(source: string | undefined, mimeType: string | undefined) {
  // Some File System Access implementations return octet-stream for a known
  // image file. The already-decoded asset record provides its actual MIME type.
  return source?.replace(/^data:(?:application\/octet-stream)?;base64,/, mimeType?.startsWith('image/') ? `data:${mimeType};base64,` : '$&')
}

export async function prepareCanvasMedia(item: CanvasInsert): Promise<PreparedCanvasMedia> {
  const match = /^data:((?:image|audio|video)\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(item.dataUrl ?? '')
  if (!match || !match[1].startsWith(item.type + '/')) throw new Error('媒体类型与数据不匹配')
  if (match[2].length > 64 * 1024 * 1024) throw new Error('单个媒体文件上限48MB')
  const raw = atob(match[2]); const bytes = Uint8Array.from(raw, char => char.charCodeAt(0))
  if (!bytes.length) throw new Error('媒体文件为空')
  const file = new File([bytes], item.fileName ?? item.title ?? 'canvas-media', { type: match[1] })
  if (item.type === 'image') {
    const asset = await createImageAssetFromFile(file)
    const size = fitImageNodeSize(asset.naturalWidth, asset.naturalHeight)
    return { type: 'imageNode', imageAsset: asset, width: size.width, height: size.height, data: {
      title: '', assetId: asset.id, naturalWidth: asset.naturalWidth, naturalHeight: asset.naturalHeight, overlayStrokes: [],
    } }
  }
  if (item.type === 'audio') {
    const asset = await createAudioAsset(file); const size = fitAudioNodeSize()
    return { type: 'audioNode', audioAsset: asset, width: size.width, height: size.height, data: {
      title: '', assetId: asset.id, relativePath: asset.relativePath, audioSrc: asset.dataUrl,
    } }
  }
  if (item.type !== 'video') throw new Error('不支持的媒体类型')
  // Malformed/unsupported video must not hold the canvas bridge indefinitely.
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    const asset = await Promise.race([
      createVideoAssetFromFile(file),
      new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error('视频解码超时，请检查格式')), 20000) }),
    ])
    const size = fitVideoNodeSize(asset.naturalWidth, asset.naturalHeight)
    return { type: 'videoNode', videoAsset: asset, width: size.width, height: size.height, data: {
      title: '', assetId: asset.id, posterSrc: asset.posterSrc, naturalWidth: asset.naturalWidth,
      naturalHeight: asset.naturalHeight, duration: asset.duration,
    } }
  } finally { clearTimeout(timeout) }
}

export async function readCanvasImage(state: CanvasAgentState, nodeId: string, assetId?: string, loaded?: {
  images: Record<string, StoredImageAssetRecord>; videos: Record<string, StoredVideoAssetRecord>
}) {
  const node = state.nodes.find(node => node.id === nodeId)
  if (!node) throw new Error('图片所在节点不存在')
  const data = node.data
  let imageDataUrl: string | undefined
  if (node.type === 'imageNode' && 'assetId' in data && data.assetId) {
    if (assetId && assetId !== data.assetId) throw new Error('图片不属于此节点')
    const asset = loaded?.images[data.assetId] ?? await getImageAsset(data.assetId)
    imageDataUrl = imageData(asset?.variants.medium ?? asset?.variants.full, asset?.mimeType)
  } else if (node.type === 'diagramNode' && 'document' in data) {
    const ids = normalizeDiagramDocument(data.document).blocks.flatMap(block => block.type === 'image' ? [block.assetId] : [])
    const id = assetId ?? ids[0]
    if (!id || !ids.includes(id)) throw new Error('图片不属于此流程图节点')
    const asset = loaded?.images[id] ?? await getImageAsset(id); imageDataUrl = imageData(asset?.variants.medium ?? asset?.variants.full, asset?.mimeType)
  } else if (node.type === 'videoNode' && 'assetId' in data && data.assetId) {
    imageDataUrl = (loaded?.videos[data.assetId] ?? await getVideoAsset(data.assetId))?.posterSrc
  } else if (node.type === 'imageNode' && 'imageSrc' in data && typeof data.imageSrc === 'string') {
    imageDataUrl = data.imageSrc
  }
  if (!imageDataUrl?.startsWith('data:image/')) throw new Error('图片内容缺失或仍是外部地址，不能声称已看到实际图片')
  return { nodeId, imageDataUrl, version: state.version, note: node.type === 'videoNode' ? '仅视频封面，不代表已阅读完整视频' : '节点实际图片内容' }
}
