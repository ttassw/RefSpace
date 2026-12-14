export type ProjectAssetKind = 'image' | 'video'

export type StagedProjectAsset = {
  id: string
  version: number
}

export type ProjectAssetStagingSnapshot = {
  projectId: string
  imageAssets: StagedProjectAsset[]
  videoAssets: StagedProjectAsset[]
}

export function selectProjectAssetIdsForSave(options: {
  saveKind: 'incremental' | 'full-copy'
  referencedImageAssetIds: Iterable<string>
  referencedVideoAssetIds: Iterable<string>
  stagingSnapshot: ProjectAssetStagingSnapshot
}) {
  return options.saveKind === 'full-copy'
    ? {
        imageAssetIds: uniqueAssetIds(options.referencedImageAssetIds),
        videoAssetIds: uniqueAssetIds(options.referencedVideoAssetIds),
      }
    : {
        imageAssetIds: options.stagingSnapshot.imageAssets.map((asset) => asset.id),
        videoAssetIds: options.stagingSnapshot.videoAssets.map((asset) => asset.id),
      }
}

type ProjectAssetStagingState = {
  image: Record<string, number>
  video: Record<string, number>
}

const storageKeyPrefix = 'flow-whiteboard:staged-project-assets:'
const runtimeState = new Map<string, ProjectAssetStagingState>()

function normalizeProjectId(projectId: string) {
  return projectId.trim() || 'role-flow-project'
}

function storageKey(projectId: string) {
  return `${storageKeyPrefix}${encodeURIComponent(normalizeProjectId(projectId))}`
}

function normalizeVersions(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {} as Record<string, number>
  }

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([id, version]) => id.trim().length > 0 && Number.isSafeInteger(version) && Number(version) > 0)
      .map(([id, version]) => [id, Number(version)]),
  )
}

function readState(projectId: string) {
  const normalizedProjectId = normalizeProjectId(projectId)
  const existing = runtimeState.get(normalizedProjectId)
  if (existing) {
    return existing
  }

  let state: ProjectAssetStagingState = { image: {}, video: {} }
  if (typeof window !== 'undefined') {
    try {
      const parsed = JSON.parse(window.localStorage.getItem(storageKey(normalizedProjectId)) ?? 'null') as {
        image?: unknown
        video?: unknown
      } | null
      state = {
        image: normalizeVersions(parsed?.image),
        video: normalizeVersions(parsed?.video),
      }
    } catch {
      state = { image: {}, video: {} }
    }
  }

  runtimeState.set(normalizedProjectId, state)
  return state
}

function persistState(projectId: string, state: ProjectAssetStagingState) {
  if (typeof window === 'undefined') {
    return
  }

  try {
    window.localStorage.setItem(storageKey(projectId), JSON.stringify(state))
  } catch {
    // The in-memory staging state remains authoritative for the current session.
  }
}

function uniqueAssetIds(assetIds: Iterable<string>) {
  return Array.from(new Set(Array.from(assetIds).map((id) => id.trim()).filter(Boolean)))
}

export function stageProjectAssets(options: {
  projectId: string
  imageAssetIds?: Iterable<string>
  videoAssetIds?: Iterable<string>
}) {
  const projectId = normalizeProjectId(options.projectId)
  const state = readState(projectId)

  for (const id of uniqueAssetIds(options.imageAssetIds ?? [])) {
    state.image[id] = (state.image[id] ?? 0) + 1
  }
  for (const id of uniqueAssetIds(options.videoAssetIds ?? [])) {
    state.video[id] = (state.video[id] ?? 0) + 1
  }

  persistState(projectId, state)
}

export function snapshotProjectAssetStaging(options: {
  projectId: string
  referencedImageAssetIds?: Iterable<string>
  referencedVideoAssetIds?: Iterable<string>
}): ProjectAssetStagingSnapshot {
  const projectId = normalizeProjectId(options.projectId)
  const state = readState(projectId)
  const referencedImages = options.referencedImageAssetIds
    ? new Set(uniqueAssetIds(options.referencedImageAssetIds))
    : null
  const referencedVideos = options.referencedVideoAssetIds
    ? new Set(uniqueAssetIds(options.referencedVideoAssetIds))
    : null

  return {
    projectId,
    imageAssets: Object.entries(state.image)
      .filter(([id]) => !referencedImages || referencedImages.has(id))
      .map(([id, version]) => ({ id, version })),
    videoAssets: Object.entries(state.video)
      .filter(([id]) => !referencedVideos || referencedVideos.has(id))
      .map(([id, version]) => ({ id, version })),
  }
}

export function acknowledgeProjectAssetStaging(snapshot: ProjectAssetStagingSnapshot) {
  const state = readState(snapshot.projectId)

  for (const asset of snapshot.imageAssets) {
    if (state.image[asset.id] === asset.version) {
      delete state.image[asset.id]
    }
  }
  for (const asset of snapshot.videoAssets) {
    if (state.video[asset.id] === asset.version) {
      delete state.video[asset.id]
    }
  }

  persistState(snapshot.projectId, state)
}

export function clearProjectAssetStaging(projectId: string) {
  const normalizedProjectId = normalizeProjectId(projectId)
  runtimeState.delete(normalizedProjectId)
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(storageKey(normalizedProjectId))
    } catch {
      // Nothing else can be done if localStorage is unavailable.
    }
  }
}

export function resetProjectAssetStagingForTests() {
  runtimeState.clear()
}
