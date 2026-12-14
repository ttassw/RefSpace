import type { PortableProjectBinaryAssetRecord } from './projectDirectoryStorage'
import type { StoredFlowProjectSnapshot } from './flowStorage'

const databaseName = 'refspace-audio-assets'
const storeName = 'assets'
export const audioFileAccept = 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.webm'

export function audioMimeType(file: Pick<File, 'name' | 'type'>) {
  if (file.type.startsWith('audio/')) return file.type
  const extension = file.name.split('.').at(-1)?.toLowerCase()
  return ({ mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', flac: 'audio/flac', webm: 'audio/webm' } as Record<string, string>)[extension ?? '']
}

export function audioAssetPath(id: string, mimeType: string) {
  const extension = ({ 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/ogg': 'ogg', 'audio/flac': 'flac', 'audio/webm': 'webm' } as Record<string, string>)[mimeType] ?? 'bin'
  return `assets/files/${id}.${extension}`
}

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error('当前环境不能缓存音频，请使用支持项目存储的浏览器。')); return }
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(storeName, { keyPath: 'id' })
    request.onerror = () => reject(request.error ?? new Error('音频缓存打开失败'))
    request.onsuccess = () => resolve(request.result)
  })
}

export async function importAudioAssets(assets: PortableProjectBinaryAssetRecord[]) {
  if (!assets.some(asset => asset.kind === 'audio')) return
  const database = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(storeName, 'readwrite')
      transaction.oncomplete = () => resolve()
      transaction.onerror = transaction.onabort = () => reject(transaction.error ?? new Error('音频缓存写入失败'))
      for (const asset of assets) if (asset.kind === 'audio') transaction.objectStore(storeName).put(asset)
    })
  } finally { database.close() }
}

export async function getAudioAssets(ids: string[]) {
  const records: PortableProjectBinaryAssetRecord[] = []
  if (!ids.length) return records
  const database = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(storeName, 'readonly')
      transaction.oncomplete = () => resolve()
      transaction.onerror = transaction.onabort = () => reject(transaction.error ?? new Error('音频缓存读取失败'))
      for (const id of new Set(ids)) {
        const request = transaction.objectStore(storeName).get(id)
        request.onsuccess = () => { if (request.result) records.push(request.result as PortableProjectBinaryAssetRecord) }
      }
    })
  } finally { database.close() }
  return records
}

export async function createAudioAsset(file: File) {
  const mimeType = audioMimeType(file)
  if (!mimeType) throw new Error('请选择支持的音频文件。')
  if (!file.size) throw new Error('音频文件为空。')
  if (file.size > 100 * 1024 * 1024) throw new Error('当前音频导入上限为 100 MB，请先压缩文件。')
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error ?? new Error('音频读取失败'))
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('音频读取结果无效'))
    reader.readAsDataURL(file.slice(0, file.size, mimeType))
  })
  const id = `audio-${crypto.randomUUID()}`
  const timestamp = new Date().toISOString()
  const asset: PortableProjectBinaryAssetRecord = { id, kind: 'audio', mimeType, fileName: file.name, createdAt: timestamp, updatedAt: timestamp, dataUrl, relativePath: audioAssetPath(id, mimeType) }
  await importAudioAssets([asset])
  return asset
}

// Candidate audio is also referenced: an unexported audition must survive a reload.
export function collectProjectAudioAssetIds(project: StoredFlowProjectSnapshot) {
  const ids = new Set<string>()
  for (const board of project.boards) for (const node of board.document.nodes) {
    if (node.type === 'audioNode' && 'assetId' in node.data && node.data.assetId) ids.add(node.data.assetId)
    if (node.type === 'audioProduction' && 'candidates' in node.data) {
      for (const candidate of node.data.candidates) ids.add(candidate.assetId)
    }
  }
  return Array.from(ids)
}

export async function collectAudioAssetsForSave(project: StoredFlowProjectSnapshot, source: PortableProjectBinaryAssetRecord[]) {
  const ids = collectProjectAudioAssetIds(project)
  const records = new Map(source.map(asset => [asset.id, asset]))
  const missing = ids.filter(id => !records.has(id))
  for (const asset of await getAudioAssets(missing)) records.set(asset.id, asset)
  const absent = ids.filter(id => !records.has(id))
  if (absent.length) throw new Error(`音频资源缺失，保存已停止：${absent.join('、')}`)
  return Array.from(records.values())
}
