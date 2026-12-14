export type StoredVideoAssetRecord = {
  id: string
  mimeType: string
  naturalWidth: number
  naturalHeight: number
  duration: number
  createdAt: string
  updatedAt: string
  posterSrc: string
  blob: Blob
}

export type PortableVideoAssetRecord = Omit<StoredVideoAssetRecord, 'blob'> & {
  dataUrl: string
}

const videoAssetDbName = 'role-flow-video-assets'
const videoAssetStoreName = 'video-assets'
const videoAssetDbVersion = 1

function canUseIndexedDb() {
  return typeof window !== 'undefined' && 'indexedDB' in window
}

function openVideoAssetDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    if (!canUseIndexedDb()) {
      reject(new Error('\u5f53\u524d\u73af\u5883\u4e0d\u652f\u6301 IndexedDB'))
      return
    }

    const request = window.indexedDB.open(videoAssetDbName, videoAssetDbVersion)

    request.onerror = () => {
      reject(request.error ?? new Error('\u6253\u5f00\u89c6\u9891\u8d44\u4ea7\u6570\u636e\u5e93\u5931\u8d25'))
    }

    request.onupgradeneeded = () => {
      const database = request.result

      if (!database.objectStoreNames.contains(videoAssetStoreName)) {
        database.createObjectStore(videoAssetStoreName, { keyPath: 'id' })
      }
    }

    request.onsuccess = () => {
      resolve(request.result)
    }
  })
}

function withStore<T>(mode: IDBTransactionMode, handler: (store: IDBObjectStore) => Promise<T> | T) {
  return openVideoAssetDb().then(
    (database) =>
      new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(videoAssetStoreName, mode)
        const store = transaction.objectStore(videoAssetStoreName)

        Promise.resolve(handler(store))
          .then((value) => {
            transaction.oncomplete = () => {
              database.close()
              resolve(value)
            }
            transaction.onerror = () => {
              database.close()
              reject(transaction.error ?? new Error('\u89c6\u9891\u8d44\u4ea7\u6570\u636e\u5e93\u4e8b\u52a1\u5931\u8d25'))
            }
            transaction.onabort = () => {
              database.close()
              reject(transaction.error ?? new Error('\u89c6\u9891\u8d44\u4ea7\u6570\u636e\u5e93\u4e8b\u52a1\u88ab\u4e2d\u6b62'))
            }
          })
          .catch((error) => {
            database.close()
            reject(error)
          })
      }),
  )
}

function requestToPromise<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('\u89c6\u9891\u8d44\u4ea7\u8bf7\u6c42\u5931\u8d25'))
  })
}

function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()

    reader.onerror = () => {
      reject(reader.error ?? new Error('\u8bfb\u53d6\u89c6\u9891\u6587\u4ef6\u5931\u8d25'))
    }

    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
        return
      }

      reject(new Error('\u89c6\u9891\u8bfb\u53d6\u7ed3\u679c\u65e0\u6548'))
    }

    reader.readAsDataURL(blob)
  })
}

function dataUrlToBlob(dataUrl: string) {
  const [meta, content] = dataUrl.split(',')

  if (!meta || !content) {
    throw new Error('\u89c6\u9891\u6570\u636e\u65e0\u6548')
  }

  const mimeTypeMatch = /^data:([^;]+);base64$/.exec(meta)
  const mimeType = mimeTypeMatch?.[1] ?? 'video/mp4'
  const binary = window.atob(content)
  const bytes = new Uint8Array(binary.length)

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }

  return new Blob([bytes], { type: mimeType })
}

async function waitForEvent(target: HTMLVideoElement, eventName: 'loadeddata' | 'seeked') {
  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      target.removeEventListener(eventName, handleDone)
      target.removeEventListener('error', handleError)
    }

    const handleDone = () => {
      cleanup()
      resolve()
    }

    const handleError = () => {
      cleanup()
      reject(new Error('\u89c6\u9891\u52a0\u8f7d\u5931\u8d25'))
    }

    target.addEventListener(eventName, handleDone, { once: true })
    target.addEventListener('error', handleError, { once: true })
  })
}

async function extractVideoMetadata(blob: Blob) {
  const objectUrl = URL.createObjectURL(blob)

  try {
    const video = document.createElement('video')
    video.preload = 'auto'
    video.muted = true
    video.playsInline = true
    video.src = objectUrl

    await waitForEvent(video, 'loadeddata')

    const naturalWidth = video.videoWidth || 1920
    const naturalHeight = video.videoHeight || 1080
    const duration = Number.isFinite(video.duration) ? Math.max(0, video.duration) : 0

    const posterTime = duration > 0.5 ? Math.min(0.4, Math.max(0, duration - 0.1)) : 0

    if (posterTime > 0) {
      video.currentTime = posterTime
      await waitForEvent(video, 'seeked')
    }

    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, naturalWidth)
    canvas.height = Math.max(1, naturalHeight)

    const context = canvas.getContext('2d')

    if (!context) {
      throw new Error('\u65e0\u6cd5\u521b\u5efa\u89c6\u9891\u5c01\u9762\u753b\u5e03')
    }

    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    const posterSrc = canvas.toDataURL('image/jpeg', 0.88)

    return {
      naturalWidth,
      naturalHeight,
      duration,
      posterSrc,
    }
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export async function saveVideoAsset(record: StoredVideoAssetRecord) {
  await withStore('readwrite', async (store) => {
    await requestToPromise(store.put(record))
  })

  return record
}

export async function createVideoAssetFromFile(file: Blob, options?: { assetId?: string; mimeType?: string }) {
  const metadata = await extractVideoMetadata(file)
  const now = new Date().toISOString()
  const mimeType = options?.mimeType ?? (file.type || 'video/mp4')
  const record: StoredVideoAssetRecord = {
    id: options?.assetId ?? `video-${crypto.randomUUID()}`,
    mimeType,
    naturalWidth: metadata.naturalWidth,
    naturalHeight: metadata.naturalHeight,
    duration: metadata.duration,
    createdAt: now,
    updatedAt: now,
    posterSrc: metadata.posterSrc,
    blob: file,
  }

  await saveVideoAsset(record)
  return record
}

export async function getVideoAsset(assetId: string) {
  return withStore('readonly', async (store) =>
    requestToPromise(store.get(assetId) as IDBRequest<StoredVideoAssetRecord | undefined>),
  )
}

export async function getVideoAssets(assetIds: string[]) {
  const uniqueIds = Array.from(new Set(assetIds.filter((assetId) => assetId.trim().length > 0)))

  if (uniqueIds.length === 0) {
    return {} as Record<string, StoredVideoAssetRecord>
  }

  const entries = await Promise.all(
    uniqueIds.map(async (assetId) => {
      const asset = await getVideoAsset(assetId)
      return asset ? ([assetId, asset] as const) : null
    }),
  )

  return Object.fromEntries(entries.filter((entry): entry is readonly [string, StoredVideoAssetRecord] => !!entry))
}

export async function exportVideoAssetBundle(assetIds: string[]) {
  const assetMap = await getVideoAssets(assetIds)

  return Promise.all(
    assetIds
      .map((assetId) => assetMap[assetId])
      .filter((record): record is StoredVideoAssetRecord => !!record)
      .map(async (record) => ({
        id: record.id,
        mimeType: record.mimeType,
        naturalWidth: record.naturalWidth,
        naturalHeight: record.naturalHeight,
        duration: record.duration,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        posterSrc: record.posterSrc,
        dataUrl: await blobToDataUrl(record.blob),
      })),
  )
}

export async function importVideoAssetBundle(records: PortableVideoAssetRecord[]) {
  if (records.length === 0) {
    return
  }

  await Promise.all(
    records.map(async (record) => {
      const blob = dataUrlToBlob(record.dataUrl)
      await saveVideoAsset({
        id: record.id,
        mimeType: record.mimeType,
        naturalWidth: record.naturalWidth,
        naturalHeight: record.naturalHeight,
        duration: record.duration,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        posterSrc: record.posterSrc,
        blob,
      })
    }),
  )
}
