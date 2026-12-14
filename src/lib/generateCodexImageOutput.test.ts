import { beforeEach, expect, it, vi } from 'vitest'
import { bridgeFetch } from './bridgeRuntimeConfig'
import { createImageAssetFromFile } from './imageAssetStorage'
import { createCodexImageOutputs } from './generateCodexImageOutput'

vi.mock('./bridgeRuntimeConfig', () => ({ bridgeFetch: vi.fn() }))
vi.mock('./imageAssetStorage', () => ({ createImageAssetFromFile: vi.fn() }))
beforeEach(() => { vi.mocked(bridgeFetch).mockReset(); vi.mocked(createImageAssetFromFile).mockReset() })

it('does not download image outputs after the request was invalidated', async () => {
  expect(await createCodexImageOutputs({ images: [{ url: '/image.png', path: 'image.png' }], isCurrent: () => false })).toEqual([])
  expect(bridgeFetch).not.toHaveBeenCalled()
  expect(createImageAssetFromFile).not.toHaveBeenCalled()
})

it('does not import downloaded images into the asset cache after the source changes', async () => {
  let complete!: (response: Response) => void
  let current = true
  vi.mocked(bridgeFetch).mockImplementation(() => new Promise(resolve => { complete = resolve }))
  const task = createCodexImageOutputs({ images: [{ url: '/image.png', path: 'image.png' }], isCurrent: () => current })
  current = false
  complete(new Response(new Blob(['image'], { type: 'image/png' })))
  expect(await task).toEqual([])
  expect(createImageAssetFromFile).not.toHaveBeenCalled()
})
