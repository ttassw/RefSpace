import { afterEach, expect, it, vi } from 'vitest'
import { exportImageAssetBundle, getImageAssets, importImageAssetBundle, type StoredImageAssetRecord } from './imageAssetStorage'

afterEach(() => vi.unstubAllGlobals())

function installImageCache(records: StoredImageAssetRecord[]) {
  const stored = new Map(records.map(record => [record.id, record]))
  const modes: IDBTransactionMode[] = []
  const put = vi.fn()
  function request<T>(read: () => T, complete: () => void) {
    const pending = { result: undefined as T | undefined, onsuccess: null as (() => void) | null, onerror: null }
    queueMicrotask(() => {
      pending.result = read(); pending.onsuccess?.()
      // Native IDB completes a transaction after all request microtasks.
      setTimeout(complete, 0)
    })
    return pending
  }
  const database = {
    close: vi.fn(), objectStoreNames: { contains: () => true },
    transaction: vi.fn((_name: string, mode: IDBTransactionMode) => {
      modes.push(mode)
      const transaction = { oncomplete: null as (() => void) | null, onerror: null, onabort: null,
        objectStore: () => ({
          get: (id: string) => request(() => stored.get(id), () => transaction.oncomplete?.()),
          put: (record: StoredImageAssetRecord) => {
            put(record)
            return request(() => { stored.set(record.id, record); return record.id }, () => transaction.oncomplete?.())
          },
        }) }
      return transaction
    }),
  }
  const open = vi.fn(() => {
    const pending = { result: database, onsuccess: null as (() => void) | null, onerror: null }
    queueMicrotask(() => pending.onsuccess?.())
    return pending
  })
  vi.stubGlobal('indexedDB', { open })
  return { open, modes, stored, put }
}

function image(id: string): StoredImageAssetRecord {
  return { id, schemaVersion: 7, mimeType: 'image/png', naturalWidth: 100, naturalHeight: 100,
    createdAt: 'now', updatedAt: 'now', variants: { thumb: `thumb:${id}`, medium: `medium:${id}`, full: `original:${id}` } }
}

it('reads a demanded image batch in one database transaction while retaining every original variant', async () => {
  const records = Array.from({ length: 40 }, (_, index) => image(`image-${index}`))
  const cache = installImageCache(records)
  const loaded = await getImageAssets([...records.map(record => record.id), 'image-0', 'missing'])
  expect(cache.open).toHaveBeenCalledTimes(1)
  expect(cache.modes).toEqual(['readonly'])
  expect(Object.values(loaded)).toEqual(records)
  expect(cache.put).not.toHaveBeenCalled()
  const exported = await exportImageAssetBundle(['image-0'])
  expect(exported[0].variants).toEqual(records[0].variants)
})

it('rejects preview-only records before they can replace a complete persistent asset', async () => {
  const original = image('image')
  const cache = installImageCache([original])
  const preview = { ...original, variants: { thumb: 'preview' } } as StoredImageAssetRecord
  await expect(importImageAssetBundle([preview])).rejects.toThrow('图片资产缺少完整变体')
  expect(cache.open).not.toHaveBeenCalled()
  expect(cache.stored.get('image')).toEqual(original)
})
