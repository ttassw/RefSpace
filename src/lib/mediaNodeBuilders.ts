import type { AudioNodeData } from '../components/AudioNode'
import type { Node } from 'reactflow'
import type { ImageNodeData, ImageToolMode } from '../components/ImageNode'
import type { VideoNodeData } from '../components/VideoNode'
import type { ImageAssetVariant } from './imageAssetStorage'
import { normalizeImageAnnotations } from './imageAnnotations'
import type {
  StoredAudioNodeData,
  StoredImageNodeData,
  StoredImageOverlayStroke,
  StoredVideoNodeData,
} from './flowStorage'

const defaultAudioNodeWidth = 380
const defaultAudioNodeHeight = 244
const defaultImageNodeWidth = 320
const defaultImageNodeHeight = 220
const defaultVideoNodeWidth = 360
const defaultVideoNodeHeight = 236
const mediaNodeHeaderHeight = 42

export function fitImageNodeSize(naturalWidth: number, naturalHeight: number) {
  if (!naturalWidth || !naturalHeight) {
    return { width: defaultImageNodeWidth, height: defaultImageNodeHeight }
  }

  const aspectRatio = naturalWidth / naturalHeight
  let width = Math.min(Math.max(naturalWidth * 0.22, 220), 520)
  let height = width / aspectRatio

  if (height > 420) {
    height = 420
    width = height * aspectRatio
  }

  return {
    width: Math.round(width),
    height: Math.round(height + mediaNodeHeaderHeight),
  }
}

export function fitVideoNodeSize(naturalWidth: number, naturalHeight: number) {
  if (!naturalWidth || !naturalHeight) {
    return { width: defaultVideoNodeWidth, height: defaultVideoNodeHeight }
  }

  const aspectRatio = naturalWidth / naturalHeight
  let width = Math.min(Math.max(naturalWidth * 0.28, 260), 460)
  let height = width / aspectRatio

  if (height > 300) {
    height = 300
    width = height * aspectRatio
  }

  if (height < 180) {
    height = 180
    width = height * aspectRatio
  }

  if (width > 520) {
    width = 520
    height = width / aspectRatio
  }

  if (width < 260) {
    width = 260
    height = width / aspectRatio
  }

  return {
    width: Math.round(width),
    height: Math.round(height + mediaNodeHeaderHeight),
  }
}

export function chooseImageVariant(
  nodeWidth: number,
  nodeHeight: number,
  viewportZoom: number,
  options?: { viewer?: boolean; devicePixelRatio?: number },
): ImageAssetVariant {
  if (options?.viewer) {
    return 'full'
  }

  const requestedPixelRatio = options?.devicePixelRatio ?? 1
  const pixelRatio = Number.isFinite(requestedPixelRatio) && requestedPixelRatio > 0 ? requestedPixelRatio : 1
  const longestVisibleEdge = Math.max(nodeWidth, nodeHeight) * viewportZoom * pixelRatio

  // Match the actual stored longest-edge sizes without decoding oversized images.
  if (longestVisibleEdge <= 480) return 'thumb'
  if (longestVisibleEdge <= 2048) return 'medium'
  return 'full'
}

type BuildAttachedImageNodeOptions = {
  readOnly: boolean
  groupedChildZIndex: number
  onTitleChange: (nodeId: string, nextValue: string) => void
  onOverlayChange: (nodeId: string, nextValue: StoredImageOverlayStroke[]) => void
  onToolChange: (nodeId: string, nextValue: ImageToolMode) => void
  onOpenViewer: (nodeId: string) => void
  onResizeStateChange: (nodeId: string, nextValue: boolean) => void
  onEditStart: (nodeId: string) => void
  onEditEnd: () => void
}

type BuildAttachedVideoNodeOptions = {
  readOnly: boolean
  groupedChildZIndex: number
  onTitleChange: (nodeId: string, nextValue: string) => void
  onOpenViewer: (nodeId: string) => void
  onHoverChange: (nodeId: string, hovered: boolean) => void
  onResizeStateChange: (nodeId: string, nextValue: boolean) => void
  onEditStart: (nodeId: string) => void
  onEditEnd: () => void
}

type BuildAttachedAudioNodeOptions = {
  readOnly: boolean
  groupedChildZIndex: number
  onTitleChange: (nodeId: string, nextValue: string) => void
  onEditStart: (nodeId: string) => void
  onEditEnd: () => void
}

export function fitAudioNodeSize() {
  return { width: defaultAudioNodeWidth, height: defaultAudioNodeHeight }
}

export function buildAttachedImageNode(
  node: Node<StoredImageNodeData>,
  options: BuildAttachedImageNodeOptions,
): Node<ImageNodeData> {
  const imageData = node.data
  const imageAnnotations = normalizeImageAnnotations(imageData.imageAnnotations)
  const naturalWidth = imageData.naturalWidth
  const naturalHeight = imageData.naturalHeight
  const fittedSize = fitImageNodeSize(naturalWidth, naturalHeight)

  return {
    ...node,
    width: fittedSize.width,
    height: fittedSize.height,
    style: {
      ...node.style,
      width: fittedSize.width,
      height: fittedSize.height,
    },
    zIndex: node.parentNode ? options.groupedChildZIndex : node.zIndex,
    data: {
      title: imageData.title,
      assetId: imageData.assetId,
      imageSrc: imageData.imageSrc,
      naturalWidth,
      naturalHeight,
      overlayStrokes: imageData.overlayStrokes ?? [],
      ...(imageAnnotations ? { imageAnnotations } : {}),
      onTitleChange: (nextValue: string) => options.onTitleChange(node.id, nextValue),
      onOverlayChange: (nextValue: StoredImageOverlayStroke[]) => options.onOverlayChange(node.id, nextValue),
      onToolChange: (nextValue: ImageToolMode) => options.onToolChange(node.id, nextValue),
      onOpenViewer: () => options.onOpenViewer(node.id),
      onResizeStateChange: (nextValue: boolean) => options.onResizeStateChange(node.id, nextValue),
      onEditStart: () => options.onEditStart(node.id),
      onEditEnd: options.onEditEnd,
      readOnly: options.readOnly,
    },
  }
}

export function buildAttachedVideoNode(
  node: Node<StoredVideoNodeData>,
  options: BuildAttachedVideoNodeOptions,
): Node<VideoNodeData> {
  const videoData = node.data
  const fittedSize = fitVideoNodeSize(videoData.naturalWidth, videoData.naturalHeight)

  return {
    ...node,
    width: fittedSize.width,
    height: fittedSize.height,
    style: {
      ...node.style,
      width: fittedSize.width,
      height: fittedSize.height,
    },
    zIndex: node.parentNode ? options.groupedChildZIndex : node.zIndex,
    data: {
      title: videoData.title,
      assetId: videoData.assetId,
      posterSrc: videoData.posterSrc,
      naturalWidth: videoData.naturalWidth,
      naturalHeight: videoData.naturalHeight,
      duration: videoData.duration,
      onTitleChange: (nextValue: string) => options.onTitleChange(node.id, nextValue),
      onOpenViewer: () => options.onOpenViewer(node.id),
      onHoverChange: (hovered: boolean) => options.onHoverChange(node.id, hovered),
      onResizeStateChange: (nextValue: boolean) => options.onResizeStateChange(node.id, nextValue),
      onEditStart: () => options.onEditStart(node.id),
      onEditEnd: options.onEditEnd,
      readOnly: options.readOnly,
    },
  }
}

export function buildAttachedAudioNode(
  node: Node<StoredAudioNodeData>,
  options: BuildAttachedAudioNodeOptions,
): Node<AudioNodeData> {
  const audioData = node.data
  const fittedSize = fitAudioNodeSize()

  return {
    ...node,
    width: fittedSize.width,
    height: fittedSize.height,
    style: {
      ...node.style,
      width: fittedSize.width,
      height: fittedSize.height,
    },
    zIndex: node.parentNode ? options.groupedChildZIndex : node.zIndex,
    data: {
      ...audioData,
      title: audioData.title,
      audioSrc: audioData.audioSrc,
      voiceId: audioData.voiceId,
      voiceOrigin: audioData.voiceOrigin,
      description: audioData.description,
      transcript: audioData.transcript,
      duration: audioData.duration,
      onTitleChange: (nextValue: string) => options.onTitleChange(node.id, nextValue),
      onEditStart: () => options.onEditStart(node.id),
      onEditEnd: options.onEditEnd,
      readOnly: options.readOnly,
    },
  }
}

export function toStoredImageNode(node: Node<ImageNodeData>): Node<StoredImageNodeData> {
  const fittedSize = fitImageNodeSize(node.data.naturalWidth, node.data.naturalHeight)

  return {
    ...node,
    width: fittedSize.width,
    height: fittedSize.height,
    style: {
      ...node.style,
      width: fittedSize.width,
      height: fittedSize.height,
    },
    data: {
      title: node.data.title,
      assetId: node.data.assetId,
      imageSrc: node.data.imageSrc,
      naturalWidth: node.data.naturalWidth,
      naturalHeight: node.data.naturalHeight,
      overlayStrokes: node.data.overlayStrokes,
      ...(node.data.imageAnnotations ? { imageAnnotations: node.data.imageAnnotations } : {}),
    },
  }
}

export function toStoredVideoNode(node: Node<VideoNodeData>): Node<StoredVideoNodeData> {
  const fittedSize = fitVideoNodeSize(node.data.naturalWidth, node.data.naturalHeight)

  return {
    ...node,
    style: {
      ...node.style,
      width: fittedSize.width,
      height: fittedSize.height,
    },
    data: {
      title: node.data.title,
      assetId: node.data.assetId,
      posterSrc: node.data.posterSrc,
      naturalWidth: node.data.naturalWidth,
      naturalHeight: node.data.naturalHeight,
      duration: node.data.duration,
    },
  }
}

export function toStoredAudioNode(node: Node<AudioNodeData>): Node<StoredAudioNodeData> {
  const fittedSize = fitAudioNodeSize()

  return {
    ...node,
    style: {
      ...node.style,
      width: fittedSize.width,
      height: fittedSize.height,
    },
    data: {
      title: node.data.title,
      assetId: node.data.assetId,
      relativePath: node.data.relativePath,
      migrationMissingAsset: node.data.migrationMissingAsset,
      productionKind: node.data.productionKind,
      audioSrc: node.data.audioSrc,
      voiceId: node.data.voiceId,
      voiceOrigin: node.data.voiceOrigin,
      description: node.data.description,
      transcript: node.data.transcript,
      duration: node.data.duration,
    },
  }
}
