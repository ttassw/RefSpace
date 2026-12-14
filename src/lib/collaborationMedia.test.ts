import { describe, expect, it, vi } from 'vitest'
import type { Node } from 'reactflow'
import type { DesktopHost } from '../platform'
import type { StoredFlowDocument, StoredFlowProjectSnapshot, StoredNodeData } from './flowStorage'
import type { CollaborationBackupBundle } from './collaborationBackup'
import { collectCollaborationMedia } from './collaborationMedia'
import { normalizeVideoGeneration } from './jimengGeneration'

type Readers = NonNullable<Parameters<typeof collectCollaborationMedia>[2]>
const image = (id: string, value = id): CollaborationBackupBundle['imageAssets'][number] => ({ id, mimeType: 'image/png', naturalWidth: 2, naturalHeight: 2,
  createdAt: '', updatedAt: '', variants: { thumb: `data:image/png;base64,${btoa(value)}`, medium: `data:image/png;base64,${btoa(value)}`, full: `data:image/png;base64,${btoa(value)}` } })
const video = (value = 'directory-video'): CollaborationBackupBundle['videoAssets'][number] & { posterSrc: string } => ({ id: 'clip', mimeType: 'video/mp4', naturalWidth: 2, naturalHeight: 2,
  duration: 1, createdAt: '', updatedAt: '', posterSrc: '', dataUrl: `data:video/mp4;base64,${btoa(value)}` })
const binary = (id: string, kind: 'file' | 'audio'): CollaborationBackupBundle['binaryAssets'][number] => ({ id, kind,
  mimeType: kind === 'audio' ? 'audio/wav' : 'application/pdf', fileName: id, createdAt: '', updatedAt: '', dataUrl: `data:${kind === 'audio' ? 'audio/wav' : 'application/pdf'};base64,Ynl0ZXM=` })
const node = (id: string, type: string, data: unknown): Node<StoredNodeData> => ({ id, type, data: data as StoredNodeData, position: { x: 1, y: 2 } })
function board(id: string, nodes: Node<StoredNodeData>[]) {
  const document: StoredFlowDocument = { id, title: id, updatedAt: '', nodes, edges: [], viewport: { x: 0, y: 0, zoom: 1 } }
  return { document, summary: { id, title: id, updatedAt: '', pinned: false, order: 0, nodeCount: nodes.length, edgeCount: 0, previewNodes: [] } }
}
function fixture() {
  const generation = normalizeVideoGeneration({ parts: [{ type: 'image', id: 'current', nodeId: 'reference', assetId: 'img-current' }],
    jobs: [{ jobId: 'completed', state: 'succeeded', draftKey: 'saved', inputSnapshot: {
      parts: [{ type: 'image', id: 'old-part', nodeId: 'old-reference', assetId: 'img-job' }],
      images: [{ nodeId: 'old-reference', assetId: 'img-job', title: '历史输入' }], settings: { model: '', ratio: '16:9', duration: 5, resolution: '720p' },
    } }] })
  const snapshot: StoredFlowProjectSnapshot = { id: 'project', title: '完整项目', updatedAt: '', lastFlowId: 'hot', folders: [], boards: [
    board('hot', [node('hot-image', 'imageNode', { assetId: 'img-hot' })]),
    board('cold', [node('document', 'diagramNode', { document: { blocks: [{ id: 'body', type: 'image', assetId: 'img-body', alt: '' }] } }),
      node('generation', 'videoGeneration', generation), node('clip', 'videoNode', { assetId: 'clip' }), node('aud', 'audioNode', { assetId: 'audio' }),
      node('production', 'audioProduction', { candidates: [{ id: 'candidate', assetId: 'audition' }] }), node('attachment', 'attachmentNode', { assetId: 'attachment' })]),
  ] }
  return { snapshot, imageAssets: ['img-hot', 'img-body', 'img-current', 'img-job'].map(id => image(id)), videoAssets: [video()], binaryAssets: [binary('audio', 'audio'), binary('audition', 'audio'), binary('attachment', 'file')] }
}
function dependencies(bundle = fixture()) {
  return {
    getImageAssets: vi.fn<Readers['getImageAssets']>().mockResolvedValue({}),
    exportVideoAssetBundle: vi.fn<Readers['exportVideoAssetBundle']>().mockResolvedValue([]),
    getAudioAssets: vi.fn<Readers['getAudioAssets']>().mockResolvedValue([]),
    loadProjectAssetsById: vi.fn<Readers['loadProjectAssetsById']>().mockResolvedValue({ imageAssets: bundle.imageAssets, videoAssets: bundle.videoAssets, binaryAssets: [] }),
    readProjectBinaryAssetsFromDirectory: vi.fn<Readers['readProjectBinaryAssetsFromDirectory']>().mockResolvedValue(bundle.binaryAssets),
    loadHostProjectAssetsById: vi.fn<Readers['loadHostProjectAssetsById']>().mockResolvedValue({ imageAssets: bundle.imageAssets, videoAssets: bundle.videoAssets, binaryAssets: bundle.binaryAssets }),
  }
}
const directory = { kind: 'directory', name: 'source-directory' } as FileSystemDirectoryHandle

describe('complete detached collaboration media collection', () => {
  it('includes cold-board document images, current and historical generation inputs, audio candidates and attachments', async () => {
    const bundle = fixture(), readers = dependencies(bundle), assertCurrent = vi.fn()
    readers.readProjectBinaryAssetsFromDirectory.mockResolvedValue([...bundle.binaryAssets, binary('unreferenced', 'file')])
    const result = await collectCollaborationMedia(bundle.snapshot, { directoryHandle: directory, assertCurrent }, readers)
    expect(readers.loadProjectAssetsById).toHaveBeenCalledWith(directory, { imageAssetIds: ['img-hot', 'img-body', 'img-current', 'img-job'], videoAssetIds: ['clip'] })
    expect(result).toEqual(bundle)
    expect(result.snapshot).not.toBe(bundle.snapshot)
    expect(result.imageAssets[0]).not.toBe(bundle.imageAssets[0])
    expect(result.imageAssets[0].variants).not.toBe(bundle.imageAssets[0].variants)
    expect(result.videoAssets[0]).not.toBe(bundle.videoAssets[0])
    expect(result.binaryAssets[0]).not.toBe(bundle.binaryAssets[0])
    result.snapshot.boards[1].document.title = 'mutated result'
    result.imageAssets[0].variants.full = 'mutated result'
    result.binaryAssets[0].fileName = 'mutated result'
    expect(bundle.snapshot.boards[1].document.title).toBe('cold')
    expect(bundle.imageAssets[0].variants.full).not.toBe('mutated result')
    expect(bundle.binaryAssets[0].fileName).toBe('audio')
    expect(assertCurrent).toHaveBeenCalled()
    expect(readers.getImageAssets).not.toHaveBeenCalled()
  })

  it('uses the host source and preserves directory authority over non-staged live image caches', async () => {
    const bundle = fixture(), readers = dependencies(bundle), host = { runtime: 'tauri' } as DesktopHost
    const result = await collectCollaborationMedia(bundle.snapshot, { host, projectRoot: 'project-root', directoryHandle: directory,
      images: { 'img-hot': image('img-hot', 'other-project-cache') }, assertCurrent() {} }, readers)
    expect(result.imageAssets[0]).toEqual(bundle.imageAssets[0])
    expect(readers.loadHostProjectAssetsById).toHaveBeenCalledWith({ host, projectRoot: 'project-root', imageAssetIds: ['img-hot', 'img-body', 'img-current', 'img-job'], videoAssetIds: ['clip'] })
    expect(readers.loadProjectAssetsById).not.toHaveBeenCalled()
    expect(readers.readProjectBinaryAssetsFromDirectory).not.toHaveBeenCalled()
  })

  it('prefers explicitly staged images without replacing unrelated directory media', async () => {
    const bundle = fixture(), readers = dependencies(bundle), staged = image('img-hot', 'newly-staged')
    const result = await collectCollaborationMedia(bundle.snapshot, { directoryHandle: directory,
      images: { 'img-hot': staged, 'img-body': image('img-body', 'stale-cache') }, stagedImageIds: new Set(['img-hot']), assertCurrent() {} }, readers)
    expect(result.imageAssets.find(asset => asset.id === 'img-hot')).toEqual(staged)
    expect(result.imageAssets.find(asset => asset.id === 'img-body')).toEqual(bundle.imageAssets[1])
    expect(bundle.imageAssets[0]).not.toEqual(staged)
  })

  it('prefers explicitly staged videos even when the original directory has the same ID', async () => {
    const bundle = fixture(), readers = dependencies(bundle), staged = video('newly-staged-video')
    readers.exportVideoAssetBundle.mockResolvedValue([staged])
    const result = await collectCollaborationMedia(bundle.snapshot, { directoryHandle: directory, stagedVideoIds: new Set(['clip']), assertCurrent() {} }, readers)
    expect(readers.exportVideoAssetBundle).toHaveBeenCalledWith(['clip'])
    expect(result.videoAssets).toEqual([staged])
    expect(bundle.videoAssets).toEqual([video()])
  })

  it('loads a staged image from IDB without accepting unrelated records from that cache response', async () => {
    const bundle = fixture(), readers = dependencies(bundle), staged = image('img-hot', 'staged-IDB')
    readers.getImageAssets.mockResolvedValue({ 'img-hot': staged, 'img-body': image('img-body', 'unrelated-cache') })
    const result = await collectCollaborationMedia(bundle.snapshot, { directoryHandle: directory, stagedImageIds: new Set(['img-hot']), assertCurrent() {} }, readers)
    expect(readers.getImageAssets).toHaveBeenCalledWith(['img-hot'])
    expect(result.imageAssets.find(asset => asset.id === 'img-hot')).toEqual(staged)
    expect(result.imageAssets.find(asset => asset.id === 'img-body')).toEqual(bundle.imageAssets[1])
  })

  it('does not fall back to an older saved video when the declared staged record is missing', async () => {
    const bundle = fixture(), readers = dependencies(bundle)
    await expect(collectCollaborationMedia(bundle.snapshot, { directoryHandle: directory, stagedVideoIds: new Set(['clip']), assertCurrent() {} }, readers)).rejects.toThrow('视频 clip')
  })

  it('falls back to IDB for an unbound project and detaches the captured snapshot before awaits', async () => {
    const bundle = fixture(), original = structuredClone(bundle), readers = dependencies(bundle)
    let release: (value: Record<string, CollaborationBackupBundle['imageAssets'][number]>) => void = () => {}
    readers.getImageAssets.mockImplementation(() => new Promise(resolve => { release = resolve }))
    readers.exportVideoAssetBundle.mockResolvedValue(bundle.videoAssets)
    readers.getAudioAssets.mockResolvedValue(bundle.binaryAssets)
    const pending = collectCollaborationMedia(bundle.snapshot, { assertCurrent() {} }, readers)
    bundle.snapshot.boards[1].document.title = 'later edit'
    release(Object.fromEntries(bundle.imageAssets.map(asset => [asset.id, asset])))
    const result = await pending
    expect(result.snapshot).toEqual(original.snapshot)
    expect(readers.loadProjectAssetsById).not.toHaveBeenCalled()
    expect(readers.loadHostProjectAssetsById).not.toHaveBeenCalled()
    expect(readers.getAudioAssets).toHaveBeenCalledWith(['audio', 'audition', 'attachment'])
  })

  it.each(['loadProjectAssetsById', 'readProjectBinaryAssetsFromDirectory', 'loadHostProjectAssetsById'] as const)('rejects %s I/O errors rather than hiding them with cached assets', async reader => {
    const bundle = fixture(), readers = dependencies(bundle)
    readers[reader].mockRejectedValue(new Error('disk offline'))
    readers.getImageAssets.mockResolvedValue(Object.fromEntries(bundle.imageAssets.map(asset => [asset.id, asset])))
    readers.exportVideoAssetBundle.mockResolvedValue(bundle.videoAssets)
    readers.getAudioAssets.mockResolvedValue(bundle.binaryAssets)
    const source = reader === 'loadHostProjectAssetsById' ? { host: { runtime: 'tauri' } as DesktopHost, projectRoot: 'root' } : { directoryHandle: directory }
    await expect(collectCollaborationMedia(bundle.snapshot, { ...source, assertCurrent() {} }, readers)).rejects.toThrow('备份源目录读取失败：disk offline')
    expect(readers.getImageAssets).not.toHaveBeenCalled()
    expect(readers.exportVideoAssetBundle).not.toHaveBeenCalled()
    expect(readers.getAudioAssets).not.toHaveBeenCalled()
  })

  it('rejects a source switch during directory I/O before collecting further assets', async () => {
    const bundle = fixture(), readers = dependencies(bundle)
    let changed = false
    readers.loadProjectAssetsById.mockImplementation(async () => { changed = true; return { imageAssets: bundle.imageAssets, videoAssets: bundle.videoAssets, binaryAssets: [] } })
    await expect(collectCollaborationMedia(bundle.snapshot, { directoryHandle: directory, assertCurrent() { if (changed) throw new Error('source changed') } }, readers)).rejects.toThrow('source changed')
    expect(readers.readProjectBinaryAssetsFromDirectory).not.toHaveBeenCalled()
    expect(readers.getImageAssets).not.toHaveBeenCalled()
  })

  it('rejects a source switch while waiting for staged/IDB inputs', async () => {
    const bundle = fixture(), readers = dependencies(bundle)
    let changed = false
    readers.getImageAssets.mockImplementation(async () => { changed = true; return Object.fromEntries(bundle.imageAssets.map(asset => [asset.id, asset])) })
    readers.exportVideoAssetBundle.mockResolvedValue(bundle.videoAssets)
    readers.getAudioAssets.mockResolvedValue(bundle.binaryAssets)
    await expect(collectCollaborationMedia(bundle.snapshot, { assertCurrent() { if (changed) throw new Error('source changed') } }, readers)).rejects.toThrow('source changed')
  })

  it('refuses incomplete references and does not fill missing directory images from unrelated IDB records', async () => {
    const bundle = fixture(), readers = dependencies(bundle)
    readers.loadProjectAssetsById.mockResolvedValue({ imageAssets: [], videoAssets: bundle.videoAssets, binaryAssets: [] })
    await expect(collectCollaborationMedia(bundle.snapshot, { directoryHandle: directory, assertCurrent() {} }, readers)).rejects.toThrow('恢复所需素材不完整：图片 img-hot')
    expect(readers.getImageAssets.mock.calls.flatMap(([ids]) => ids)).toEqual([])
    expect(bundle.imageAssets).toHaveLength(4)
  })

  it('does not fill missing directory audio or attachments from unrelated global IDB data', async () => {
    const bundle = fixture(), readers = dependencies(bundle)
    readers.readProjectBinaryAssetsFromDirectory.mockResolvedValue([])
    readers.getAudioAssets.mockResolvedValue(bundle.binaryAssets)
    await expect(collectCollaborationMedia(bundle.snapshot, { directoryHandle: directory, assertCurrent() {} }, readers)).rejects.toThrow('文件 audio')
    expect(readers.getAudioAssets).not.toHaveBeenCalled()
  })

  it.each(['thumb', 'medium', 'full'] as const)('rejects an image record with missing %s content', async variant => {
    const bundle = fixture(), readers = dependencies(bundle)
    bundle.imageAssets[0].variants[variant] = ''
    await expect(collectCollaborationMedia(bundle.snapshot, { directoryHandle: directory, assertCurrent() {} }, readers)).rejects.toThrow()
  })

  it.each(['', 'https://example.com/video.mp4', 'data:video/mp4;base64,?', 'data:video/mp4;base64,Zh=='])('rejects incomplete or invalid video data %s', async source => {
    const bundle = fixture(), readers = dependencies(bundle)
    bundle.videoAssets[0].dataUrl = source
    await expect(collectCollaborationMedia(bundle.snapshot, { directoryHandle: directory, assertCurrent() {} }, readers)).rejects.toThrow()
  })

  it.each(['audio', 'attachment'])('rejects a %s record containing only an external address', async id => {
    const bundle = fixture(), readers = dependencies(bundle)
    bundle.binaryAssets.find(asset => asset.id === id)!.dataUrl = 'file:///missing/original'
    await expect(collectCollaborationMedia(bundle.snapshot, { directoryHandle: directory, assertCurrent() {} }, readers)).rejects.toThrow()
  })

  it('accepts legal unpadded base64 and empty generic files without requiring media magic bytes', async () => {
    const bundle = fixture(), readers = dependencies(bundle)
    bundle.imageAssets[0].variants.full = 'data:image/png;base64,YQ'
    bundle.binaryAssets.find(asset => asset.id === 'attachment')!.dataUrl = 'data:application/pdf;base64,'
    const result = await collectCollaborationMedia(bundle.snapshot, { directoryHandle: directory, assertCurrent() {} }, readers)
    expect(result.imageAssets[0].variants.full).toBe('data:image/png;base64,YQ')
    expect(result.binaryAssets.find(asset => asset.id === 'attachment')!.dataUrl).toBe('data:application/pdf;base64,')
  })

  it('preserves standalone inline media but refuses assetless external-only nodes', async () => {
    const bundle = fixture(), readers = dependencies(bundle)
    bundle.snapshot.boards = [board('hot', [node('inline', 'imageNode', { imageSrc: 'data:image/png;base64,YQ==' })])]
    const result = await collectCollaborationMedia(bundle.snapshot, { assertCurrent() {} }, readers)
    expect(result.imageAssets).toEqual([])
    expect(result.snapshot).toEqual(bundle.snapshot)
    bundle.snapshot.boards[0].document.nodes[0].data = { title: 'external', imageSrc: 'https://example.com/image.png', naturalWidth: 1, naturalHeight: 1, overlayStrokes: [] }
    await expect(collectCollaborationMedia(bundle.snapshot, { assertCurrent() {} }, readers)).rejects.toThrow()
  })
})
