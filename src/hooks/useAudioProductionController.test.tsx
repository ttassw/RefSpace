import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mountHook } from '../test/mountHook'
import { projectSaveSession } from '../lib/projectSaveSession'
import { createAudioAsset } from '../lib/audioAssetStorage'
import { configureAudioGenerationProvider, type AudioGenerationProvider } from '../lib/audioGenerationProvider'
import { normalizeAudioProduction } from '../lib/audioProductionTypes'
import { useAudioProductionController } from './useAudioProductionController'

vi.mock('../lib/audioAssetStorage', () => ({ createAudioAsset: vi.fn() }))
type Options = Parameters<typeof useAudioProductionController>[0]
const cleanups: Array<() => Promise<void>> = []
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes }); return { resolve, promise } }
const file = new File(['test-audio'], 'test.wav', { type: 'audio/wav' })
beforeEach(() => {
  Object.assign(projectSaveSession, { projectId: 'P', generation: 1, revision: 0, persistedRevision: 0 })
  configureAudioGenerationProvider(null)
  vi.mocked(createAudioAsset).mockReset().mockResolvedValue({ id: 'audio-id', kind: 'audio', fileName: file.name, mimeType: file.type, relativePath: 'assets/files/audio-id.wav', createdAt: '', updatedAt: '', dataUrl: 'data:audio/wav;base64,dGVzdA==' })
})
afterEach(async () => { for (const cleanup of cleanups.splice(0)) await cleanup(); configureAudioGenerationProvider(null) })
async function mountController() {
  const data = normalizeAudioProduction(null); data.drafts['sound-effects'].prompt = '雨声'
  let options: Options = { projectId: 'P', boardId: 'A', sourceEpoch: 0, isReadonly: false, nodes: [{ id: 'source', type: 'audioProduction', position: { x: 0, y: 0 }, data }], onChange: vi.fn() }
  const hook = await mountHook(() => useAudioProductionController(options)); cleanups.push(hook.unmount)
  return { hook, get options() { return options }, async update(patch: Partial<Options>) { options = { ...options, ...patch }; await hook.render() },
    async start(action: 'generate' | 'resume' | 'importFile' = 'generate') { let task!: Promise<void>; await act(async () => { task = action === 'importFile' ? hook.current.importFile('source', file) : hook.current[action]('source') }); return { task } } }
}
function provider(patch: Partial<AudioGenerationProvider> = {}) {
  const result: AudioGenerationProvider = { id: 'test', label: 'Test adapter', capabilities: { kinds: ['sound-effects', 'music', 'voice-design'] }, submit: vi.fn().mockResolvedValue({ id: 'job' }), getStatus: vi.fn().mockResolvedValue('succeeded'), getResult: vi.fn().mockResolvedValue({ file, duration: 5 }), ...patch }
  configureAudioGenerationProvider(result); return result
}
it('does not generate when no real service is configured, but permits a real local audition', async () => {
  const ui = await mountController(); const generation = await ui.start(); await act(async () => generation.task)
  expect(createAudioAsset).not.toHaveBeenCalled(); expect(ui.hook.current.errors.source).toContain('尚未配置')
  const imported = await ui.start('importFile'); await act(async () => imported.task)
  expect(ui.options.onChange).toHaveBeenCalledWith('source', expect.objectContaining({ candidates: [expect.objectContaining({ assetId: 'audio-id', relativePath: 'assets/files/audio-id.wav' })] }))
})
it('deduplicates simultaneous submit clicks and publishes an audition only after its file is cached', async () => {
  const submission = deferred<{ id: string }>(); const api = provider({ submit: vi.fn().mockReturnValue(submission.promise) })
  const ui = await mountController(); const first = await ui.start(); const second = await ui.start()
  expect(api.submit).toHaveBeenCalledOnce()
  await act(async () => { submission.resolve({ id: 'job' }); await first.task; await second.task })
  expect(createAudioAsset).toHaveBeenCalledOnce()
  expect(ui.options.onChange).toHaveBeenLastCalledWith('source', expect.objectContaining({ job: expect.objectContaining({ status: 'succeeded' }), candidates: [expect.objectContaining({ id: 'test:job' })] }))
})
it.each(['project', 'board', 'source', 'session', 'readonly', 'delete', 'edit', 'unmount'] as const)('discards late generation after %s changes', async change => {
  const download = deferred<{ file: File }>(); provider({ getResult: vi.fn().mockReturnValue(download.promise) })
  const ui = await mountController(); const result = await ui.start()
  switch (change) {
    case 'project': await ui.update({ projectId: 'Q' }); break
    case 'board': await ui.update({ boardId: 'B' }); break
    case 'source': await ui.update({ sourceEpoch: 1 }); break
    case 'session': projectSaveSession.generation++; break
    case 'readonly': await ui.update({ isReadonly: true }); break
    case 'delete': await ui.update({ nodes: [] }); break
    case 'edit': await ui.update({ nodes: ui.options.nodes.map(node => ({ ...node, data: { ...node.data, kind: 'music' } })) }); break
    case 'unmount': await ui.hook.unmount(); break
  }
  vi.mocked(ui.options.onChange).mockClear()
  await act(async () => { download.resolve({ file }); await result.task })
  expect(createAudioAsset).not.toHaveBeenCalled(); expect(ui.options.onChange).not.toHaveBeenCalled()
})
it('recovers by querying the original job id without replaying submission', async () => {
  const api = provider(); const ui = await mountController()
  await ui.update({ nodes: ui.options.nodes.map(node => ({ ...node, data: { ...node.data, job: { id: 'original-job', providerId: api.id, kind: 'sound-effects', status: 'running' } } })) })
  const result = await ui.start('resume'); await act(async () => result.task)
  expect(api.submit).not.toHaveBeenCalled(); expect(api.getStatus).toHaveBeenCalledWith('original-job', expect.any(AbortSignal))
})
it('does not replace an existing audition when querying a completed job twice', async () => {
  const api = provider(); const ui = await mountController()
  const data = normalizeAudioProduction(ui.options.nodes[0].data)
  data.job = { id: 'job', providerId: api.id, kind: data.kind, status: 'succeeded' }
  data.candidates = [{ id: 'test:job', assetId: 'old-audio', fileName: 'old.wav', kind: data.kind }]
  await ui.update({ nodes: [{ ...ui.options.nodes[0], data }] })
  const result = await ui.start('resume'); await act(async () => result.task)
  expect(createAudioAsset).not.toHaveBeenCalled()
  expect(ui.options.onChange).toHaveBeenLastCalledWith('source', { job: expect.objectContaining({ status: 'succeeded' }) })
})
