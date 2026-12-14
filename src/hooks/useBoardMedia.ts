import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { Node } from 'reactflow'
import type { DesktopHost, ProjectRootToken } from '../platform'
import type { WebRuntimeKernel } from '../runtime/webRuntimeKernel'
import { collectBoardMediaDemand, type BoardMediaDemandOptions } from '../lib/boardMediaDemand'
import { collectDiagramImageAssetIds } from '../lib/diagramDocument'
import { getImageAssets, importImageAssetBundle, type StoredImageAssetRecord } from '../lib/imageAssetStorage'
import { getVideoAssets, importVideoAssetBundle, type StoredVideoAssetRecord } from '../lib/videoAssetStorage'
import { loadProjectAssetsById } from '../lib/projectDirectoryStorage'
import { loadHostProjectAssetsById } from '../lib/hostProjectStorage'
import { snapshotProjectAssetStaging } from '../lib/projectAssetStaging'
import { releaseObjectUrlCache, syncObjectUrlCache } from '../lib/objectUrlCache'

export function useBoardMediaState(runtimeKernelRef: RefObject<WebRuntimeKernel>) {
  const [imageAssetMap, setImageAssetMapState] = useState<Record<string, StoredImageAssetRecord>>({})
  const [videoAssetMap, setVideoAssetMapState] = useState<Record<string, StoredVideoAssetRecord>>({})
  const [videoObjectUrlMap, setVideoObjectUrlMap] = useState<Record<string, string>>({})
  const [mediaLoadError, setMediaLoadError] = useState('')
  const [mediaLoadRetry, setMediaLoadRetry] = useState(0)
  const imageAssetMapRef = useRef(imageAssetMap)
  const videoAssetMapRef = useRef(videoAssetMap)
  const videoObjectUrlMapRef = useRef(videoObjectUrlMap)
  const videoObjectUrlCacheRef = useRef(new Map<string, string>())
  const updateImageAssetMap = useCallback((
    updater: Record<string, StoredImageAssetRecord> | ((currentMap: Record<string, StoredImageAssetRecord>) => Record<string, StoredImageAssetRecord>),
  ) => {
    setImageAssetMapState((currentMap) => {
      const nextMap = typeof updater === 'function' ? updater(currentMap) : updater
      imageAssetMapRef.current = nextMap
      runtimeKernelRef.current.dispatchRuntimeAction({
        type: 'SYNC_CACHE',
        imageAssetIds: Object.keys(nextMap),
        videoAssetIds: Object.keys(videoAssetMapRef.current),
      })
      return nextMap
    })
  }, [runtimeKernelRef])
  const updateVideoAssetMap = useCallback((
    updater: Record<string, StoredVideoAssetRecord> | ((currentMap: Record<string, StoredVideoAssetRecord>) => Record<string, StoredVideoAssetRecord>),
  ) => {
    setVideoAssetMapState((currentMap) => {
      const nextMap = typeof updater === 'function' ? updater(currentMap) : updater
      videoAssetMapRef.current = nextMap
      runtimeKernelRef.current.dispatchRuntimeAction({
        type: 'SYNC_CACHE',
        imageAssetIds: Object.keys(imageAssetMapRef.current),
        videoAssetIds: Object.keys(nextMap),
      })
      return nextMap
    })
  }, [runtimeKernelRef])

  useEffect(() => { imageAssetMapRef.current = imageAssetMap }, [imageAssetMap])
  useEffect(() => { videoAssetMapRef.current = videoAssetMap }, [videoAssetMap])
  useEffect(() => { videoObjectUrlMapRef.current = videoObjectUrlMap }, [videoObjectUrlMap])
  const resetMedia = useCallback(() => {
    releaseObjectUrlCache(videoObjectUrlCacheRef.current)
    updateImageAssetMap({})
    updateVideoAssetMap({})
    setVideoObjectUrlMap({})
  }, [updateImageAssetMap, updateVideoAssetMap])
  const retryMediaLoad = useCallback(() => {
    setMediaLoadError('')
    setMediaLoadRetry(value => value + 1)
  }, [])
  return {
    imageAssetMap, videoAssetMap, videoObjectUrlMap,
    imageAssetMapRef, videoAssetMapRef, videoObjectUrlMapRef, videoObjectUrlCacheRef,
    updateImageAssetMap, updateVideoAssetMap, setVideoObjectUrlMap,
    mediaLoadError, mediaLoadRetry, setMediaLoadError, resetMedia, retryMediaLoad,
  }
}

type BoardMediaState = ReturnType<typeof useBoardMediaState>

export function useBoardMediaLoading({
  nodes, desktopHost, workspaceDirectoryHandle, workspaceProjectRoot, projectIdRef,
  persistedImageAssetIdsRef, persistedVideoAssetIdsRef, media,
  visibleNodeIds, openedDocumentNodeId, requiredImageAssetIds, requiredVideoAssetIds,
  mediaScopeKey,
}: {
  nodes: Node[]
  desktopHost: DesktopHost
  workspaceDirectoryHandle: FileSystemDirectoryHandle | null
  workspaceProjectRoot: ProjectRootToken | null
  projectIdRef: RefObject<string>
  persistedImageAssetIdsRef: RefObject<Set<string>>
  persistedVideoAssetIdsRef: RefObject<Set<string>>
  media: BoardMediaState
  mediaScopeKey?: string
} & BoardMediaDemandOptions) {
  const isTauriDesktop = desktopHost.runtime === 'tauri'
  const {
    imageAssetMap, videoAssetMap, videoObjectUrlCacheRef, mediaLoadRetry, setMediaLoadError,
    imageAssetMapRef, updateImageAssetMap, updateVideoAssetMap, setVideoObjectUrlMap,
  } = media
  const sourceRef = useRef({ desktopHost, workspaceDirectoryHandle, workspaceProjectRoot, projectId: projectIdRef.current, mediaScopeKey, active: true })
  if (sourceRef.current.desktopHost !== desktopHost || sourceRef.current.workspaceDirectoryHandle !== workspaceDirectoryHandle ||
      sourceRef.current.workspaceProjectRoot !== workspaceProjectRoot || sourceRef.current.projectId !== projectIdRef.current ||
      sourceRef.current.mediaScopeKey !== mediaScopeKey) {
    sourceRef.current = { desktopHost, workspaceDirectoryHandle, workspaceProjectRoot, projectId: projectIdRef.current, mediaScopeKey, active: true }
  }
  const source = sourceRef.current
  useEffect(() => {
    source.active = true
    return () => { source.active = false }
  }, [source])

  const ensureImages = useCallback(async (ids: readonly string[], consumerIsCurrent: () => boolean = () => true) => {
    const assertCurrent = () => {
      if (!source.active || sourceRef.current !== source || !consumerIsCurrent()) throw new Error('素材来源已切换，请重试')
    }
    assertCurrent()
    const uniqueIds = [...new Set(ids.filter(id => id.trim().length > 0))]
    const missingIds = uniqueIds.filter(id => !imageAssetMapRef.current[id])
    if (missingIds.length > 0) {
      const stagedIds = new Set(snapshotProjectAssetStaging({ projectId: source.projectId }).imageAssets.map(asset => asset.id))
      const directoryIds = missingIds.filter(id => !stagedIds.has(id))
      let imageAssets: StoredImageAssetRecord[] = []
      if (isTauriDesktop && source.workspaceProjectRoot) {
        imageAssets = (await loadHostProjectAssetsById({ host: source.desktopHost, projectRoot: source.workspaceProjectRoot, imageAssetIds: directoryIds })).imageAssets
      } else if (!isTauriDesktop && source.workspaceDirectoryHandle) {
        imageAssets = (await loadProjectAssetsById(source.workspaceDirectoryHandle, { imageAssetIds: directoryIds, videoAssetIds: [] })).imageAssets
      }
      assertCurrent()
      if (imageAssets.length > 0) {
        await importImageAssetBundle(imageAssets)
        assertCurrent()
        for (const asset of imageAssets) persistedImageAssetIdsRef.current.add(asset.id)
      }
      const records = await getImageAssets(missingIds)
      assertCurrent()
      if (Object.keys(records).length > 0) updateImageAssetMap(currentMap => ({ ...currentMap, ...records }))
      return uniqueIds.flatMap(id => records[id] ?? imageAssetMapRef.current[id] ?? [])
    }
    return uniqueIds.flatMap(id => imageAssetMapRef.current[id] ?? [])
  }, [source, isTauriDesktop, imageAssetMapRef, persistedImageAssetIdsRef, updateImageAssetMap])
  const ensureImageAssets = useCallback((ids: readonly string[]) => ensureImages(ids), [ensureImages])
  const demand = collectBoardMediaDemand(nodes, { visibleNodeIds, openedDocumentNodeId, requiredImageAssetIds, requiredVideoAssetIds })
  // Position/selection changes must not cancel an unchanged pending asset read.
  const imageDemandKey = JSON.stringify(demand.imageAssetIds)
  const videoDemandKey = JSON.stringify(demand.videoAssetIds)
  const retainedImageKey = JSON.stringify(collectDiagramImageAssetIds(nodes).sort())
  useEffect(() => {
    let cancelled = false
    const assetIds: string[] = JSON.parse(imageDemandKey)
    const missingAssetIds = assetIds.filter((assetId) => !imageAssetMap[assetId])

    if (missingAssetIds.length === 0) {
      return () => {
        cancelled = true
      }
    }

    void ensureImages(missingAssetIds, () => !cancelled).catch((error) => {
      if (!cancelled) setMediaLoadError(`素材读取失败：${error instanceof Error ? error.message : '未知错误'}`)
    })

    return () => {
      cancelled = true
    }
  }, [setMediaLoadError, imageAssetMap, mediaLoadRetry, imageDemandKey, ensureImages])

  useEffect(() => {
    let cancelled = false
    const assetIds: string[] = JSON.parse(videoDemandKey)
    const isCurrent = () => !cancelled && source.active && sourceRef.current === source
    const missingAssetIds = assetIds.filter((assetId) => !videoAssetMap[assetId])

    if (missingAssetIds.length === 0) {
      return () => {
        cancelled = true
      }
    }

    void (async () => {
      if (isTauriDesktop && workspaceProjectRoot) {
        const { videoAssets } = await loadHostProjectAssetsById({
          host: desktopHost,
          projectRoot: workspaceProjectRoot,
          videoAssetIds: missingAssetIds,
        })

        if (!isCurrent()) return
        if (videoAssets.length > 0) {
          await importVideoAssetBundle(videoAssets)
          if (!isCurrent()) return
          for (const asset of videoAssets) persistedVideoAssetIdsRef.current.add(asset.id)
        }
      }

      if (!isTauriDesktop && workspaceDirectoryHandle) {
        const stagedVideoIds = new Set(snapshotProjectAssetStaging({ projectId: projectIdRef.current }).videoAssets.map(asset => asset.id))
        const { videoAssets } = await loadProjectAssetsById(workspaceDirectoryHandle, { imageAssetIds: [], videoAssetIds: missingAssetIds.filter(id => !stagedVideoIds.has(id)) })
        if (!isCurrent()) return
        if (videoAssets.length > 0) {
          await importVideoAssetBundle(videoAssets)
          if (!isCurrent()) return
          for (const asset of videoAssets) persistedVideoAssetIdsRef.current.add(asset.id)
        }
      }
      if (!isCurrent()) return
      const records = await getVideoAssets(missingAssetIds)

      if (!isCurrent() || Object.keys(records).length === 0) {
        return
      }

      updateVideoAssetMap((currentMap) => ({
        ...currentMap,
        ...records,
      }))
    })().catch((error) => {
      if (isCurrent()) setMediaLoadError(`素材读取失败：${error instanceof Error ? error.message : '未知错误'}`)
    })

    return () => {
      cancelled = true
    }
  }, [source, setMediaLoadError, desktopHost, projectIdRef, persistedVideoAssetIdsRef, isTauriDesktop, mediaLoadRetry, videoDemandKey, updateVideoAssetMap, videoAssetMap, workspaceDirectoryHandle, workspaceProjectRoot])

  useEffect(() => {
    const cache = videoObjectUrlCacheRef.current
    const referencedVideoAssetIds = new Set<string>(JSON.parse(videoDemandKey))

    const nextObjectUrlMap = syncObjectUrlCache({
      cache,
      assets: videoAssetMap,
      referencedAssetIds: referencedVideoAssetIds,
      createUrl: (asset) => URL.createObjectURL(asset.blob),
    })

    setVideoObjectUrlMap((currentMap) => {
      const currentKeys = Object.keys(currentMap)
      const nextKeys = Object.keys(nextObjectUrlMap)

      if (
        currentKeys.length === nextKeys.length &&
        nextKeys.every((key) => currentMap[key] === nextObjectUrlMap[key])
      ) {
        return currentMap
      }

      return nextObjectUrlMap
    })
  }, [videoDemandKey, videoAssetMap, setVideoObjectUrlMap, videoObjectUrlCacheRef])

  useEffect(() => {
    const cache = videoObjectUrlCacheRef.current
    return () => releaseObjectUrlCache(cache)
  }, [videoObjectUrlCacheRef])

  useEffect(() => {
    // Retain this board's already loaded originals for existing synchronous tools.
    const referencedImageAssetIds = new Set<string>(JSON.parse(retainedImageKey))
    const referencedVideoAssetIds = new Set<string>(JSON.parse(videoDemandKey))

    updateImageAssetMap((currentMap) => {
      const nextEntries = Object.entries(currentMap).filter(([assetId]) => referencedImageAssetIds.has(assetId))

      return nextEntries.length === Object.keys(currentMap).length
        ? currentMap
        : Object.fromEntries(nextEntries)
    })
    updateVideoAssetMap((currentMap) => {
      const nextEntries = Object.entries(currentMap).filter(([assetId]) => referencedVideoAssetIds.has(assetId))

      return nextEntries.length === Object.keys(currentMap).length
        ? currentMap
        : Object.fromEntries(nextEntries)
    })
  }, [retainedImageKey, videoDemandKey, updateImageAssetMap, updateVideoAssetMap])

  return { ensureImageAssets }
}
