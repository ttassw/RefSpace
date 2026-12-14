import { beforeEach, describe, expect, it } from 'vitest'
import {
  acknowledgeProjectAssetStaging,
  resetProjectAssetStagingForTests,
  selectProjectAssetIdsForSave,
  snapshotProjectAssetStaging,
  stageProjectAssets,
} from './projectAssetStaging'

describe('project asset staging', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetProjectAssetStagingForTests()
  })

  it('snapshots only referenced staged assets and deduplicates shared ids', () => {
    stageProjectAssets({
      projectId: 'project-a',
      imageAssetIds: ['image-a', 'image-a', 'unreferenced'],
      videoAssetIds: ['video-a'],
    })

    const snapshot = snapshotProjectAssetStaging({
      projectId: 'project-a',
      referencedImageAssetIds: ['image-a'],
      referencedVideoAssetIds: ['video-a', 'video-a'],
    })

    expect(snapshot.imageAssets.map((asset) => asset.id)).toEqual(['image-a'])
    expect(snapshot.videoAssets.map((asset) => asset.id)).toEqual(['video-a'])
  })

  it('does not acknowledge an asset that was staged again during the save', () => {
    stageProjectAssets({ projectId: 'project-a', imageAssetIds: ['image-a'] })
    const saving = snapshotProjectAssetStaging({ projectId: 'project-a' })

    stageProjectAssets({ projectId: 'project-a', imageAssetIds: ['image-a'] })
    acknowledgeProjectAssetStaging(saving)

    expect(snapshotProjectAssetStaging({ projectId: 'project-a' }).imageAssets).toEqual([
      { id: 'image-a', version: 2 },
    ])
  })

  it('restores staged ids from localStorage after the runtime cache is reset', () => {
    stageProjectAssets({ projectId: 'project-a', videoAssetIds: ['video-large'] })
    resetProjectAssetStagingForTests()

    expect(snapshotProjectAssetStaging({ projectId: 'project-a' }).videoAssets).toEqual([
      { id: 'video-large', version: 1 },
    ])
  })

  it('does not select an old large video for incremental save merely because a dirty board references it', () => {
    stageProjectAssets({ projectId: 'project-a', imageAssetIds: ['image-new'] })
    const stagingSnapshot = snapshotProjectAssetStaging({
      projectId: 'project-a',
      referencedImageAssetIds: ['image-new'],
      referencedVideoAssetIds: ['video-large-existing'],
    })

    expect(selectProjectAssetIdsForSave({
      saveKind: 'incremental',
      referencedImageAssetIds: ['image-new'],
      referencedVideoAssetIds: ['video-large-existing'],
      stagingSnapshot,
    })).toEqual({
      imageAssetIds: ['image-new'],
      videoAssetIds: [],
    })
    expect(selectProjectAssetIdsForSave({
      saveKind: 'full-copy',
      referencedImageAssetIds: ['image-new'],
      referencedVideoAssetIds: ['video-large-existing', 'video-large-existing'],
      stagingSnapshot,
    }).videoAssetIds).toEqual(['video-large-existing'])
  })
})
