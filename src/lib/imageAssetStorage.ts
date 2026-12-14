import { mapMediaInBatches } from './mediaLoading'

export type ImageAssetVariant = 'thumb' | 'medium' | 'full'

export type StoredImageAssetRecord = {
  id: string
  schemaVersion?: number
  mimeType: string
  naturalWidth: number
  naturalHeight: number
  createdAt: string
  updatedAt: string
  variants: Record<ImageAssetVariant, string>
}

const imageAssetDbName = 'role-flow-image-assets'
const imageAssetStoreName = 'image-assets'
const imageAssetDbVersion = 1
const currentImageAssetSchemaVersion = 7

const variantMaxSizes: Record<ImageAssetVariant, number> = {
  thumb: 480,
  medium: 2048,
  full: 4096,
}

function canUseIndexedDb() {
  return typeof window !== 'undefined' && 'indexedDB' in window
}

function openImageAssetDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    if (!canUseIndexedDb()) {
      reject(new Error('当前环境不支持 IndexedDB'))
      return
    }

    const request = window.indexedDB.open(imageAssetDbName, imageAssetDbVersion)

    request.onerror = () => {
      reject(request.error ?? new Error('打开图片资产数据库失败'))
    }

    request.onupgradeneeded = () => {
      const database = request.result

      if (!database.objectStoreNames.contains(imageAssetStoreName)) {
        database.createObjectStore(imageAssetStoreName, { keyPath: 'id' })
      }
    }

    request.onsuccess = () => {
      resolve(request.result)
    }
  })
}

function withStore<T>(mode: IDBTransactionMode, handler: (store: IDBObjectStore) => Promise<T> | T) {
  return openImageAssetDb().then(
    (database) =>
      new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(imageAssetStoreName, mode)
        const store = transaction.objectStore(imageAssetStoreName)

        Promise.resolve(handler(store))
          .then((value) => {
            transaction.oncomplete = () => {
              database.close()
              resolve(value)
            }
            transaction.onerror = () => {
              database.close()
              reject(transaction.error ?? new Error('图片资产数据库事务失败'))
            }
            transaction.onabort = () => {
              database.close()
              reject(transaction.error ?? new Error('图片资产数据库事务被中止'))
            }
          })
          .catch((error) => {
            database.close()
            reject(error)
          })
      }),
  )
}

function readFileAsDataUrl(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()

    reader.onerror = () => {
      reject(reader.error ?? new Error('读取图片失败'))
    }

    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
        return
      }

      reject(new Error('图片读取结果无效'))
    }

    reader.readAsDataURL(file)
  })
}

function loadImageElement(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.decoding = 'async'

    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('图片加载失败'))
    image.src = src
  })
}

function normalizeMimeType(mimeType?: string) {
  if (!mimeType) {
    return 'image/jpeg'
  }

  if (mimeType === 'image/png' || mimeType === 'image/webp' || mimeType === 'image/jpeg') {
    return mimeType
  }

  return 'image/jpeg'
}

function getCanvasTargetSize(width: number, height: number, maxSize: number) {
  const longestEdge = Math.max(width, height)

  if (!Number.isFinite(longestEdge) || longestEdge <= 0) {
    return { width: 1, height: 1 }
  }

  if (longestEdge <= maxSize) {
    return {
      width: Math.max(1, Math.round(width)),
      height: Math.max(1, Math.round(height)),
    }
  }

  const scale = maxSize / longestEdge

  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

type CropBounds = {
  x: number
  y: number
  width: number
  height: number
}

function getPixelOffset(width: number, x: number, y: number) {
  return (y * width + x) * 4
}

function colorDistance(
  data: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
  reference: { r: number; g: number; b: number; a: number },
) {
  const offset = getPixelOffset(width, x, y)
  const r = data[offset]
  const g = data[offset + 1]
  const b = data[offset + 2]
  const a = data[offset + 3]

  return (
    Math.abs(r - reference.r) +
    Math.abs(g - reference.g) +
    Math.abs(b - reference.b) +
    Math.abs(a - reference.a)
  )
}

function cornersShareBackground(data: Uint8ClampedArray, width: number, height: number) {
  const samplePoints = [
    { x: 0, y: 0 },
    { x: width - 1, y: 0 },
    { x: 0, y: height - 1 },
    { x: width - 1, y: height - 1 },
  ]
  const cornerValues = samplePoints.map(({ x, y }) => {
    const offset = getPixelOffset(width, x, y)
    return {
      r: data[offset],
      g: data[offset + 1],
      b: data[offset + 2],
      a: data[offset + 3],
    }
  })

  const reference = cornerValues[0]

  if (reference.a < 235) {
    return null
  }

  const consistent = cornerValues.every((value) => {
    const delta =
      Math.abs(value.r - reference.r) +
      Math.abs(value.g - reference.g) +
      Math.abs(value.b - reference.b) +
      Math.abs(value.a - reference.a)
    return delta <= 28
  })

  return consistent ? reference : null
}

function averageReferenceColor(
  data: Uint8ClampedArray,
  width: number,
  points: Array<{ x: number; y: number }>,
) {
  if (points.length === 0) {
    return null
  }

  let totalR = 0
  let totalG = 0
  let totalB = 0
  let totalA = 0

  for (const point of points) {
    const offset = getPixelOffset(width, point.x, point.y)
    totalR += data[offset]
    totalG += data[offset + 1]
    totalB += data[offset + 2]
    totalA += data[offset + 3]
  }

  return {
    r: Math.round(totalR / points.length),
    g: Math.round(totalG / points.length),
    b: Math.round(totalB / points.length),
    a: Math.round(totalA / points.length),
  }
}

function createHorizontalEdgeReference(
  data: Uint8ClampedArray,
  width: number,
  y: number,
  startX: number,
  endX: number,
) {
  const sampleCount = Math.min(Math.max(8, endX - startX + 1), 32)
  const points = Array.from({ length: sampleCount }, (_, index) => {
    const ratio = sampleCount === 1 ? 0 : index / (sampleCount - 1)
    const x = Math.round(startX + ratio * (endX - startX))
    return { x, y }
  })

  return averageReferenceColor(data, width, points)
}

function createVerticalEdgeReference(
  data: Uint8ClampedArray,
  width: number,
  x: number,
  startY: number,
  endY: number,
) {
  const sampleCount = Math.min(Math.max(8, endY - startY + 1), 32)
  const points = Array.from({ length: sampleCount }, (_, index) => {
    const ratio = sampleCount === 1 ? 0 : index / (sampleCount - 1)
    const y = Math.round(startY + ratio * (endY - startY))
    return { x, y }
  })

  return averageReferenceColor(data, width, points)
}

function detectEdgeBackgroundTrimBounds(
  data: Uint8ClampedArray,
  width: number,
  baseBounds: CropBounds,
) {
  const rowTolerance = 112
  const columnTolerance = 112

  const rowMatchesReference = (y: number, reference: { r: number; g: number; b: number; a: number } | null) => {
    if (!reference || reference.a < 210) {
      return false
    }

    const sampleCount = Math.min(baseBounds.width, 40)
    let mismatches = 0

    for (let index = 0; index < sampleCount; index += 1) {
      const ratio = sampleCount === 1 ? 0 : index / (sampleCount - 1)
      const x = Math.round(baseBounds.x + ratio * (baseBounds.width - 1))

      if (colorDistance(data, width, x, y, reference) > rowTolerance) {
        mismatches += 1
      }
    }

    return mismatches <= Math.max(2, Math.floor(sampleCount * 0.12))
  }

  const columnMatchesReference = (x: number, reference: { r: number; g: number; b: number; a: number } | null) => {
    if (!reference || reference.a < 210) {
      return false
    }

    const sampleCount = Math.min(baseBounds.height, 40)
    let mismatches = 0

    for (let index = 0; index < sampleCount; index += 1) {
      const ratio = sampleCount === 1 ? 0 : index / (sampleCount - 1)
      const y = Math.round(baseBounds.y + ratio * (baseBounds.height - 1))

      if (colorDistance(data, width, x, y, reference) > columnTolerance) {
        mismatches += 1
      }
    }

    return mismatches <= Math.max(2, Math.floor(sampleCount * 0.12))
  }

  let left = baseBounds.x
  let right = baseBounds.x + baseBounds.width - 1
  let top = baseBounds.y
  let bottom = baseBounds.y + baseBounds.height - 1

  const topReference = createHorizontalEdgeReference(data, width, top, left, right)
  const bottomReference = createHorizontalEdgeReference(data, width, bottom, left, right)
  const leftReference = createVerticalEdgeReference(data, width, left, top, bottom)
  const rightReference = createVerticalEdgeReference(data, width, right, top, bottom)

  while (top < bottom && rowMatchesReference(top, topReference)) {
    top += 1
  }

  while (bottom > top && rowMatchesReference(bottom, bottomReference)) {
    bottom -= 1
  }

  while (left < right && columnMatchesReference(left, leftReference)) {
    left += 1
  }

  while (right > left && columnMatchesReference(right, rightReference)) {
    right -= 1
  }

  const trimmedWidth = right - left + 1
  const trimmedHeight = bottom - top + 1

  if (
    left === baseBounds.x &&
    right === baseBounds.x + baseBounds.width - 1 &&
    top === baseBounds.y &&
    bottom === baseBounds.y + baseBounds.height - 1
  ) {
    return null
  }

  if (trimmedWidth < baseBounds.width * 0.2 || trimmedHeight < baseBounds.height * 0.2) {
    return null
  }

  return {
    x: left,
    y: top,
    width: trimmedWidth,
    height: trimmedHeight,
  }
}

function detectUniformBorderTrimBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  reference: { r: number; g: number; b: number; a: number },
) {
  const tolerance = 84

  const rowMatchesBackground = (y: number) => {
    const sampleCount = Math.min(width, 24)
    let mismatches = 0

    for (let index = 0; index < sampleCount; index += 1) {
      const x = Math.round((index / Math.max(1, sampleCount - 1)) * (width - 1))
      if (colorDistance(data, width, x, y, reference) > tolerance) {
        mismatches += 1
      }
    }

    return mismatches <= Math.max(3, Math.floor(sampleCount * 0.3))
  }

  const columnMatchesBackground = (x: number) => {
    const sampleCount = Math.min(height, 24)
    let mismatches = 0

    for (let index = 0; index < sampleCount; index += 1) {
      const y = Math.round((index / Math.max(1, sampleCount - 1)) * (height - 1))
      if (colorDistance(data, width, x, y, reference) > tolerance) {
        mismatches += 1
      }
    }

    return mismatches <= Math.max(3, Math.floor(sampleCount * 0.3))
  }

  let left = 0
  let right = width - 1
  let top = 0
  let bottom = height - 1

  while (left < right && columnMatchesBackground(left)) {
    left += 1
  }

  while (right > left && columnMatchesBackground(right)) {
    right -= 1
  }

  while (top < bottom && rowMatchesBackground(top)) {
    top += 1
  }

  while (bottom > top && rowMatchesBackground(bottom)) {
    bottom -= 1
  }

  if (left === 0 && right === width - 1 && top === 0 && bottom === height - 1) {
    return null
  }

  const trimmedWidth = right - left + 1
  const trimmedHeight = bottom - top + 1

  if (trimmedWidth < width * 0.18 || trimmedHeight < height * 0.18) {
    return null
  }

  return {
    x: left,
    y: top,
    width: trimmedWidth,
    height: trimmedHeight,
  }
}

function detectBackgroundContentBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  reference: { r: number; g: number; b: number; a: number },
) {
  const tolerance = 78
  const alphaThreshold = 18
  let left = width
  let right = -1
  let top = height
  let bottom = -1

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = getPixelOffset(width, x, y)
      const alpha = data[offset + 3]

      if (alpha <= alphaThreshold) {
        continue
      }

      if (colorDistance(data, width, x, y, reference) <= tolerance) {
        continue
      }

      if (x < left) {
        left = x
      }
      if (x > right) {
        right = x
      }
      if (y < top) {
        top = y
      }
      if (y > bottom) {
        bottom = y
      }
    }
  }

  if (right < left || bottom < top) {
    return null
  }

  const padding = 6
  const paddedLeft = Math.max(0, left - padding)
  const paddedTop = Math.max(0, top - padding)
  const paddedRight = Math.min(width - 1, right + padding)
  const paddedBottom = Math.min(height - 1, bottom + padding)
  const trimmedWidth = paddedRight - paddedLeft + 1
  const trimmedHeight = paddedBottom - paddedTop + 1

  if (
    paddedLeft === 0 &&
    paddedTop === 0 &&
    paddedRight === width - 1 &&
    paddedBottom === height - 1
  ) {
    return null
  }

  if (trimmedWidth < width * 0.18 || trimmedHeight < height * 0.18) {
    return null
  }

  return {
    x: paddedLeft,
    y: paddedTop,
    width: trimmedWidth,
    height: trimmedHeight,
  }
}

export function detectTransparentTrimBounds(image: HTMLImageElement): CropBounds | null {
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight

  const context = canvas.getContext('2d', { willReadFrequently: true })

  if (!context) {
    return null
  }

  context.drawImage(image, 0, 0)

  const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height)
  let left = width
  let right = -1
  let top = height
  let bottom = -1

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const alpha = data[(y * width + x) * 4 + 3]

      if (alpha <= 8) {
        continue
      }

      if (x < left) {
        left = x
      }
      if (x > right) {
        right = x
      }
      if (y < top) {
        top = y
      }
      if (y > bottom) {
        bottom = y
      }
    }
  }

  const transparentBounds =
    right >= 0 && bottom >= 0
      ? {
          x: left,
          y: top,
          width: right - left + 1,
          height: bottom - top + 1,
        }
      : null

  const baseBounds =
    transparentBounds ??
    (() => {
      const sharedBackground = cornersShareBackground(data, width, height)

      if (sharedBackground) {
        return (
          detectBackgroundContentBounds(data, width, height, sharedBackground) ??
          detectUniformBorderTrimBounds(data, width, height, sharedBackground)
        )
      }

      return {
        x: 0,
        y: 0,
        width,
        height,
      }
    })()

  if (!baseBounds) {
    return null
  }

  const edgeTrimBounds = detectEdgeBackgroundTrimBounds(data, width, baseBounds)

  return edgeTrimBounds ?? baseBounds
}

function renderVariantDataUrl(
  image: HTMLImageElement,
  mimeType: string,
  variant: ImageAssetVariant,
  cropBounds?: CropBounds | null,
) {
  const sourceWidth = cropBounds?.width ?? image.naturalWidth
  const sourceHeight = cropBounds?.height ?? image.naturalHeight
  const targetSize = getCanvasTargetSize(sourceWidth, sourceHeight, variantMaxSizes[variant])
  const canvas = document.createElement('canvas')
  canvas.width = targetSize.width
  canvas.height = targetSize.height

  const context = canvas.getContext('2d')

  if (!context) {
    throw new Error('无法创建图片画布')
  }

  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = variant === 'thumb' ? 'medium' : 'high'
  context.drawImage(
    image,
    cropBounds?.x ?? 0,
    cropBounds?.y ?? 0,
    sourceWidth,
    sourceHeight,
    0,
    0,
    targetSize.width,
    targetSize.height,
  )

  const quality =
    mimeType === 'image/jpeg'
      ? variant === 'thumb'
        ? 0.72
        : variant === 'medium'
          ? 0.86
          : 0.94
      : undefined

  return canvas.toDataURL(mimeType, quality)
}

async function buildImageAssetRecord(sourceDataUrl: string, mimeType: string, preferredId?: string): Promise<StoredImageAssetRecord> {
  const normalizedMimeType = normalizeMimeType(mimeType)
  const image = await loadImageElement(sourceDataUrl)
  const now = new Date().toISOString()

  return {
    id: preferredId ?? `asset-${crypto.randomUUID()}`,
    schemaVersion: currentImageAssetSchemaVersion,
    mimeType: normalizedMimeType,
    naturalWidth: image.naturalWidth,
    naturalHeight: image.naturalHeight,
    createdAt: now,
    updatedAt: now,
    variants: {
      thumb: renderVariantDataUrl(image, normalizedMimeType, 'thumb'),
      medium: renderVariantDataUrl(image, normalizedMimeType, 'medium'),
      full: renderVariantDataUrl(image, normalizedMimeType, 'full'),
    },
  }
}

async function upgradeLegacyImageAssetRecord(record: StoredImageAssetRecord) {
  if (record.schemaVersion === currentImageAssetSchemaVersion) {
    return record
  }

  const sourceDataUrl = record.variants.full ?? record.variants.medium ?? record.variants.thumb
  const rebuiltRecord = await buildImageAssetRecord(sourceDataUrl, record.mimeType, record.id)

  return {
    ...rebuiltRecord,
    createdAt: record.createdAt,
    updatedAt: new Date().toISOString(),
  }
}

export async function normalizeImageAssetRecord(record: StoredImageAssetRecord) {
  const normalized = await upgradeLegacyImageAssetRecord(record)
  assertCompleteImageAsset(normalized)
  return normalized
}

function assertCompleteImageAsset(record: StoredImageAssetRecord) {
  if (Object.keys(variantMaxSizes).some(variant => !record.variants[variant as ImageAssetVariant])) {
    throw new Error(`图片资产缺少完整变体：${record.id}`)
  }
}

function requestToPromise<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('图片资产请求失败'))
  })
}

export async function saveImageAsset(record: StoredImageAssetRecord) {
  assertCompleteImageAsset(record)
  await withStore('readwrite', async (store) => {
    await requestToPromise(store.put(record))
  })

  return record
}

export async function createImageAssetFromFile(file: Blob, options?: { assetId?: string; mimeType?: string }) {
  const sourceDataUrl = await readFileAsDataUrl(file)
  const record = await buildImageAssetRecord(sourceDataUrl, options?.mimeType ?? file.type, options?.assetId)
  await saveImageAsset(record)
  return record
}

export async function createImageAssetFromDataUrl(dataUrl: string, options?: { assetId?: string; mimeType?: string }) {
  const mimeTypeMatch = /^data:([^;,]+)[;,]/.exec(dataUrl)
  const record = await buildImageAssetRecord(dataUrl, options?.mimeType ?? mimeTypeMatch?.[1] ?? 'image/png', options?.assetId)
  await saveImageAsset(record)
  return record
}

export async function getImageAsset(assetId: string) {
  return (await getImageAssets([assetId]))[assetId]
}

export async function getImageAssets(assetIds: string[]) {
  const uniqueIds = Array.from(new Set(assetIds.filter((assetId) => assetId.trim().length > 0)))

  if (uniqueIds.length === 0) {
    return {} as Record<string, StoredImageAssetRecord>
  }

  const records = await withStore('readonly', store => Promise.all(uniqueIds.map(assetId =>
    requestToPromise(store.get(assetId) as IDBRequest<StoredImageAssetRecord | undefined>),
  )))
  const existingRecords = records.filter((record): record is StoredImageAssetRecord => !!record)
  const normalized = await mapMediaInBatches(existingRecords, normalizeImageAssetRecord)
  const upgrades = normalized.filter((record, index) => record !== existingRecords[index])
  if (upgrades.length > 0) {
    await withStore('readwrite', store => Promise.all(upgrades.map(record => requestToPromise(store.put(record)))))
  }
  return Object.fromEntries(normalized.map(record => [record.id, record]))
}

export async function importImageAssetBundle(records: StoredImageAssetRecord[]) {
  if (records.length === 0) {
    return [] as StoredImageAssetRecord[]
  }

  const normalizedRecords = await mapMediaInBatches(records, normalizeImageAssetRecord)

  await withStore('readwrite', async (store) => {
    await Promise.all(normalizedRecords.map((record) => requestToPromise(store.put(record))))
  })

  return normalizedRecords
}

export async function exportImageAssetBundle(assetIds: string[]) {
  const assetMap = await getImageAssets(assetIds)
  return assetIds
    .map((assetId) => assetMap[assetId])
    .filter((record): record is StoredImageAssetRecord => !!record)
}
