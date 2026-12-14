import { describe, expect, it, vi } from 'vitest'
import { releaseObjectUrlCache, syncObjectUrlCache } from './objectUrlCache'

describe('object URL cache lifecycle', () => {
  it('reuses referenced URLs and revokes assets after their last reference is removed', () => {
    const cache = new Map<string, string>()
    const createUrl = vi.fn((asset: { id: string }) => `blob:${asset.id}`)
    const revokeUrl = vi.fn()
    const assets = { a: { id: 'a' }, b: { id: 'b' } }

    expect(syncObjectUrlCache({
      cache,
      assets,
      referencedAssetIds: new Set(['a', 'b']),
      createUrl,
      revokeUrl,
    })).toEqual({ a: 'blob:a', b: 'blob:b' })
    expect(syncObjectUrlCache({
      cache,
      assets,
      referencedAssetIds: new Set(['b']),
      createUrl,
      revokeUrl,
    })).toEqual({ b: 'blob:b' })
    expect(createUrl).toHaveBeenCalledTimes(2)
    expect(revokeUrl).toHaveBeenCalledWith('blob:a')
  })

  it('revokes every remaining URL when a board is released', () => {
    const cache = new Map([['a', 'blob:a'], ['b', 'blob:b']])
    const revokeUrl = vi.fn()

    releaseObjectUrlCache(cache, revokeUrl)

    expect(revokeUrl.mock.calls.flat()).toEqual(['blob:a', 'blob:b'])
    expect(cache.size).toBe(0)
  })
})
