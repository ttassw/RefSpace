import { readFile, stat, mkdir, writeFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import type { DesktopHost, ProjectRootToken } from '../platform'
import { createRealE2eDirectory } from '../test/nodeFileSystemAccess'
import { normalizeAudioProduction } from './audioProductionTypes'
import { getDefaultFlowDocument, type StoredFlowSummary } from './flowStorage'
import { normalizePersistentNode } from './boardRuntimeSnapshot'
import { loadProjectFromDirectory, type PortableProjectBinaryAssetRecord } from './projectDirectoryStorage'
import { loadProjectFromHostRoot, writeHostProjectAssets } from './hostProjectStorage'
import { saveCurrentProject, saveCurrentProjectToHost } from './projectPersistenceService'

// Real filesystem behind the native FileHost contract; no Rust/macOS/Windows claim.
class DiskHost implements DesktopHost {
  readonly runtime = 'tauri' as const
  private readonly path: string
  constructor(path: string) { this.path = path }
  async selectProjectDirectory() { return { status: 'success' as const, projectRoot: this.path, name: 'Test' } }
  async readTextFile(_root: ProjectRootToken, path: string) {
    try { return { status: 'success' as const, contents: await readFile(join(this.path, path), 'utf8') } }
    catch { return { status: 'failed' as const, error: { code: 'not-found', message: 'Not found', path } } }
  }
  async readBinaryFile(_root: ProjectRootToken, path: string) {
    try { return { status: 'success' as const, contents: new Uint8Array(await readFile(join(this.path, path))) } }
    catch { return { status: 'failed' as const, error: { code: 'not-found', message: 'Not found', path } } }
  }
  async writeTextFileAtomic(_root: ProjectRootToken, path: string, contents: string) {
    await mkdir(join(this.path, path, '..'), { recursive: true }); await writeFile(join(this.path, path) + '.tmp', contents); await rename(join(this.path, path) + '.tmp', join(this.path, path))
    return { status: 'success' as const }
  }
  async writeBinaryFileAtomic(_root: ProjectRootToken, path: string, contents: Uint8Array) {
    await mkdir(join(this.path, path, '..'), { recursive: true }); await writeFile(join(this.path, path) + '.tmp', contents); await rename(join(this.path, path) + '.tmp', join(this.path, path))
    return { status: 'success' as const }
  }
  async createDirectory(_root: ProjectRootToken, path: string) { await mkdir(join(this.path, path), { recursive: true }); return { status: 'success' as const } }
  async pathExists(_root: ProjectRootToken, path: string) { try { await stat(join(this.path, path)); return true } catch { return false } }
  async removePath(_root: ProjectRootToken, path: string) { await rm(join(this.path, path), { recursive: true, force: true }); return { status: 'success' as const } }
  async revealInFileManager() { return { status: 'success' as const } }
}

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => { for (const cleanup of cleanups.splice(0)) await cleanup() })
const bytes = Buffer.from('immutable audio bytes')
const asset: PortableProjectBinaryAssetRecord = { id: 'audio-portable', kind: 'audio', mimeType: 'audio/wav', fileName: '雨声.wav', relativePath: 'assets/files/audio-portable.wav', createdAt: '2026-10-09', updatedAt: '2026-10-09', dataUrl: `data:audio/wav;base64,${bytes.toString('base64')}` }
function document() {
  const data = normalizeAudioProduction(null)
  data.drafts.music.prompt = '钢琴'; data.candidates = [{ id: 'audition', assetId: asset.id, relativePath: asset.relativePath, fileName: asset.fileName, kind: 'music' }]
  return { ...getDefaultFlowDocument('audio-board'), nodes: [
    { id: 'production', type: 'audioProduction', position: { x: 10, y: 20 }, data },
    normalizePersistentNode({ id: 'audio-node', type: 'audioNode', position: { x: 410, y: 20 }, data: { title: '雨声', assetId: asset.id, relativePath: asset.relativePath, audioSrc: 'blob:must-not-persist', voiceId: 'legacy-voice' } }),
  ] }
}
function summary(item: ReturnType<typeof document>): StoredFlowSummary {
  return { id: item.id, title: item.title, updatedAt: item.updatedAt, pinned: false, order: 0, nodeCount: item.nodes.length, edgeCount: 0, previewNodes: [] }
}
async function fixture() {
  const temp = await createRealE2eDirectory(); cleanups.push(temp.cleanup)
  const host = new DiskHost(temp.path); const projectRoot = temp.path
  const item = document()
  const options = { projectId: 'audio-project', projectTitle: 'Audio Project', manifestPath: 'Audio Project.flowboard-project', activeBoardId: item.id, activeDocument: item, allDocuments: [item], folders: [], boardSummaries: [summary(item)], binaryAssets: [asset], revision: 1, expectedPreviousRevision: 0 }
  return { temp, host, projectRoot, options }
}

it('host save is independently readable by the browser format and survives a full-copy Save As', async () => {
  const source = await fixture()
  const result = await saveCurrentProjectToHost({ ...source.options, host: source.host, projectRoot: source.projectRoot })
  expect(result.ok, JSON.stringify(result)).toBe(true)
  const browser = await loadProjectFromDirectory(source.temp.handle)
  expect(browser.binaryAssets?.[0]).toMatchObject({ id: asset.id, relativePath: asset.relativePath })
  expect(Buffer.from(browser.binaryAssets![0].dataUrl.split(',')[1], 'base64')).toEqual(bytes)
  expect(browser.snapshot.boards[0].document.nodes[0]).toMatchObject({ type: 'audioProduction', data: { candidates: [{ assetId: asset.id }] } })
  expect((browser.snapshot.boards[0].document.nodes[1].data as { audioSrc?: string }).audioSrc).toBeUndefined()
  const target = await createRealE2eDirectory(); cleanups.push(target.cleanup)
  const copy = await saveCurrentProject({ ...source.options, directoryHandle: target.handle, binaryAssets: browser.binaryAssets, saveKind: 'full-copy' })
  expect(copy.ok, JSON.stringify(copy)).toBe(true)
  const reopened = await loadProjectFromDirectory(target.handle)
  expect(reopened.binaryAssets?.[0].dataUrl).toBe(asset.dataUrl)
  expect(await readFile(join(target.path, asset.relativePath!))).toEqual(bytes)
})

it('browser save is readable through the host contract, and a text-only incremental save retains audio files and auditions', async () => {
  const source = await fixture()
  expect((await saveCurrentProject({ ...source.options, directoryHandle: source.temp.handle })).ok).toBe(true)
  const hostLoaded = await loadProjectFromHostRoot({ host: source.host, projectRoot: source.projectRoot, directoryName: 'Audio Project', manifestPath: 'Audio Project.flowboard-project' })
  expect(hostLoaded.binaryAssets?.[0].dataUrl).toBe(asset.dataUrl)
  expect(hostLoaded.snapshot.boards[0].document.nodes[1].data).toMatchObject({ audioSrc: asset.dataUrl, assetId: asset.id, voiceId: 'legacy-voice' })
  const before = await stat(join(source.temp.path, asset.relativePath!))
  const changed = { ...source.options.activeDocument, title: 'Edited title' }
  expect((await saveCurrentProjectToHost({ ...source.options, host: source.host, projectRoot: source.projectRoot, activeDocument: changed, allDocuments: [changed], boardSummaries: [summary(changed)], binaryAssets: [], revision: 2, expectedPreviousRevision: 1 })).ok).toBe(true)
  const after = await stat(join(source.temp.path, asset.relativePath!))
  expect(after.mtimeMs).toBe(before.mtimeMs)
  const reopened = await loadProjectFromDirectory(source.temp.handle)
  expect(reopened.binaryAssets?.[0].dataUrl).toBe(asset.dataUrl)
  expect(reopened.snapshot.boards[0].document.title).toBe('Edited title')
  expect(reopened.snapshot.boards[0].document.nodes[0].data).toMatchObject({ candidates: [{ id: 'audition' }] })
})

it('rejects a same-id audio overwrite, including changed content of equal length, and preserves the approved file', async () => {
  const source = await fixture()
  expect((await saveCurrentProjectToHost({ ...source.options, host: source.host, projectRoot: source.projectRoot })).ok).toBe(true)
  await expect(writeHostProjectAssets({ host: source.host, projectRoot: source.projectRoot, mode: 'merge', binaryAssets: [{ ...asset, dataUrl: `data:audio/wav;base64,${Buffer.alloc(bytes.length, 90).toString('base64')}` }] })).rejects.toThrow('collision')
  expect(await readFile(join(source.temp.path, asset.relativePath!))).toEqual(bytes)
  await writeHostProjectAssets({ host: source.host, projectRoot: source.projectRoot, mode: 'merge', imageAssets: [] })
  const browser = await loadProjectFromDirectory(source.temp.handle)
  expect(browser.binaryAssets?.[0].dataUrl).toBe(asset.dataUrl)
})
