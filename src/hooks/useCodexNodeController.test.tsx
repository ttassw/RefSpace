import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mountHook } from '../test/mountHook'
import { DEFAULT_CODEX_NODE_DATA } from '../lib/codexNodeTypes'
import { projectSaveSession } from '../lib/projectSaveSession'
import { getImageAssets, type StoredImageAssetRecord } from '../lib/imageAssetStorage'
import { createCodexImageOutputs, type CodexGeneratedImageOutput } from '../lib/generateCodexImageOutput'
import { runCodexNode, type RunCodexNodeResult } from '../lib/runCodexNode'
import { useCodexNodeController } from './useCodexNodeController'

vi.mock('../lib/runCodexNode', () => ({ runCodexNode: vi.fn() }))
vi.mock('../lib/imageAssetStorage', () => ({ getImageAssets: vi.fn() }))
vi.mock('../lib/generateCodexImageOutput', () => ({ createCodexImageOutputs: vi.fn() }))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

type Options = Parameters<typeof useCodexNodeController>[0]
const cleanups: Array<() => Promise<void>> = []
beforeEach(() => {
  Object.assign(projectSaveSession, { projectId: 'P', generation: 1, revision: 0, persistedRevision: 0 })
  vi.mocked(getImageAssets).mockReset()
  vi.mocked(runCodexNode).mockReset()
  vi.mocked(createCodexImageOutputs).mockReset()
})
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

async function mountController(patch: Partial<Options> = {}) {
  let assets: Record<string, StoredImageAssetRecord> = {}
  let options: Options = {
    projectId: 'P', boardId: 'A', sourceEpoch: 0, isReadonly: false,
    nodes: [{ id: 'source', type: 'codexNode', position: { x: 50, y: 80 }, data: { ...DEFAULT_CODEX_NODE_DATA, instruction: 'Expand this' } }],
    edges: [], readImageAssets: () => assets,
    onImageAssets: vi.fn(loaded => { assets = { ...assets, ...loaded } }),
    onStart: vi.fn(), onFailure: vi.fn(), onOutput: vi.fn(), ...patch,
  }
  const hook = await mountHook(() => useCodexNodeController(options))
  cleanups.push(hook.unmount)
  const update = async (next: Partial<Options>) => { options = { ...options, ...next }; await hook.render() }
  const start = async () => {
    let task!: Promise<void>
    await act(async () => { task = hook.current.runNode('source') })
    return { task }
  }
  return { get options() { return options }, update, start, hook }
}

it('uses the submitted upstream snapshot, escapes text output and retains output geometry and edges', async () => {
  const ui = await mountController()
  const text = { id: 'text', type: 'editableText', position: { x: 0, y: 0 }, data: { title: 'Input', contentHtml: '<p>Original</p>' } }
  await ui.update({ nodes: [...ui.options.nodes, text], edges: [{ id: 'input', source: 'text', target: 'source' }] })
  const response = deferred<RunCodexNodeResult>()
  vi.mocked(runCodexNode).mockReturnValue(response.promise)
  const { task } = await ui.start()
  await ui.update({ nodes: ui.options.nodes.map(node => node.id === 'text' ? { ...node, data: { ...node.data, contentHtml: '<p>Later</p>' } } : node) })
  await act(async () => { response.resolve({ ok: true, outputText: '<generated>' }); await task })
  expect(runCodexNode).toHaveBeenCalledTimes(1)
  expect(vi.mocked(runCodexNode).mock.calls[0][0].upstreamMarkdown).toContain('Original')
  expect(ui.options.onStart).toHaveBeenCalledOnce()
  expect(ui.options.onFailure).not.toHaveBeenCalled()
  expect(ui.options.onOutput).toHaveBeenCalledWith(expect.objectContaining({
    nodeId: 'source', imageAssetIds: [],
    nodes: [expect.objectContaining({ position: { x: 470, y: 80 }, data: expect.objectContaining({ contentHtml: '<div>&lt;generated&gt;</div>' }) })],
    edges: [expect.objectContaining({ source: 'source', sourceHandle: 'right-source', targetHandle: 'left-target' })],
  }))
})

const invalidations = ['project', 'board', 'source-epoch', 'session', 'readonly'] as const
it.each(invalidations.flatMap(change => [true, false].map(ok => ({ change, ok }))))(
  'discards late success/failure after $change changes (ok=$ok)', async ({ change, ok }) => {
    const ui = await mountController()
    const response = deferred<RunCodexNodeResult>()
    vi.mocked(runCodexNode).mockReturnValue(response.promise)
    const { task } = await ui.start()
    switch (change) {
      case 'project': await ui.update({ projectId: 'Q' }); break
      case 'board': await ui.update({ boardId: 'B' }); break
      case 'source-epoch': await ui.update({ sourceEpoch: 1 }); break
      case 'session': projectSaveSession.generation += 1; break
      case 'readonly': await ui.update({ isReadonly: true }); break
    }
    await act(async () => { response.resolve({ ok, outputText: 'late', error: 'late failure' }); await task })
    expect(ui.options.onOutput).not.toHaveBeenCalled()
    expect(ui.options.onFailure).not.toHaveBeenCalled()
    expect(ui.options.onImageAssets).not.toHaveBeenCalled()
    expect(runCodexNode).toHaveBeenCalledTimes(1)
  },
)

it.each(['source-epoch', 'session'] as const)('does not unlock a newer run when an older same-id completion arrives after a %s change', async change => {
  const ui = await mountController()
  const old = deferred<RunCodexNodeResult>(), newer = deferred<RunCodexNodeResult>()
  vi.mocked(runCodexNode).mockReturnValueOnce(old.promise).mockReturnValueOnce(newer.promise)
  const a = await ui.start()
  if (change === 'source-epoch') await ui.update({ sourceEpoch: 1 })
  else projectSaveSession.generation += 1
  const b = await ui.start()
  await act(async () => { old.resolve({ ok: false, error: 'old failure' }); await a.task })
  await ui.start()
  expect(runCodexNode).toHaveBeenCalledTimes(2)
  expect(ui.options.onFailure).not.toHaveBeenCalled()
  await act(async () => { newer.resolve({ ok: true, outputText: 'new result' }); await b.task })
  expect(ui.options.onOutput).toHaveBeenCalledOnce()
})

it.each(['delete', 'edit'] as const)('does not revive the old operation when undo restores a %s source', async change => {
  const ui = await mountController()
  const original = ui.options.nodes
  const old = deferred<RunCodexNodeResult>()
  vi.mocked(runCodexNode).mockReturnValue(old.promise)
  const { task } = await ui.start()
  await ui.update({ nodes: change === 'delete' ? [] : original.map(node => ({ ...node, data: { ...node.data, instruction: 'Changed' } })) })
  await ui.update({ nodes: original })
  await act(async () => { old.resolve({ ok: true, outputText: 'old result' }); await task })
  expect(ui.options.onOutput).not.toHaveBeenCalled()
  expect(ui.options.onFailure).not.toHaveBeenCalled()
})

it('does not merge late upstream assets or submit a request after its source changes', async () => {
  const ui = await mountController()
  await ui.update({
    nodes: [...ui.options.nodes, { id: 'image', type: 'imageNode', position: { x: 0, y: 0 }, data: { assetId: 'missing' } }],
    edges: [{ id: 'input', source: 'image', target: 'source' }],
  })
  const assets = deferred<Record<string, StoredImageAssetRecord>>()
  vi.mocked(getImageAssets).mockReturnValue(assets.promise)
  const { task } = await ui.start()
  expect(getImageAssets).toHaveBeenCalledWith(['missing'])
  await ui.update({ sourceEpoch: 1 })
  await act(async () => { assets.resolve({ missing: imageAsset }); await task })
  expect(runCodexNode).not.toHaveBeenCalled()
  expect(ui.options.onImageAssets).not.toHaveBeenCalled()
})

const imageAsset: StoredImageAssetRecord = {
  id: 'missing', mimeType: 'image/png', naturalWidth: 100, naturalHeight: 60,
  createdAt: '2026-10-09', updatedAt: '2026-10-09',
  variants: { thumb: 'thumb', medium: 'medium', full: 'data:image/png;base64,aW1hZ2U=' },
}

it('loads missing upstream image assets before submitting the original input snapshot', async () => {
  const ui = await mountController()
  await ui.update({
    nodes: [...ui.options.nodes, { id: 'image', type: 'imageNode', position: { x: 0, y: 0 }, data: { assetId: 'missing', title: 'Reference' } }],
    edges: [{ id: 'input', source: 'image', target: 'source' }],
  })
  vi.mocked(getImageAssets).mockResolvedValue({ missing: imageAsset })
  vi.mocked(runCodexNode).mockResolvedValue({ ok: true, outputText: 'output with image input' })
  const { task } = await ui.start()
  await act(async () => task)
  expect(ui.options.onImageAssets).toHaveBeenCalledWith({ missing: imageAsset })
  expect(runCodexNode).toHaveBeenCalledWith(expect.objectContaining({ upstreamImages: [{
    nodeId: 'image', title: 'Reference', dataUrl: imageAsset.variants.full, mimeType: 'image/png',
  }] }))
  expect(ui.options.onOutput).toHaveBeenCalledOnce()
})

it('loads cold offscreen references from the formal source and submits returned pixels before React commits the asset map', async () => {
  const ensure = vi.fn(async () => [imageAsset])
  const ui = await mountController({ ensureImageAssets: ensure, onImageAssets: vi.fn() })
  await ui.update({
    nodes: [...ui.options.nodes, { id: 'image', type: 'imageNode', position: { x: 30000, y: 0 }, data: { assetId: 'missing', title: 'Cold reference' } }],
    edges: [{ id: 'input', source: 'image', target: 'source' }],
  })
  vi.mocked(runCodexNode).mockResolvedValue({ ok: true, outputText: 'with cold reference' })
  const { task } = await ui.start()
  await act(async () => task)
  expect(ensure).toHaveBeenCalledWith(['missing'])
  expect(getImageAssets).not.toHaveBeenCalled()
  expect(ui.options.readImageAssets()).toEqual({})
  expect(runCodexNode).toHaveBeenCalledWith(expect.objectContaining({ upstreamImages: [{
    nodeId: 'image', title: 'Cold reference', dataUrl: imageAsset.variants.full, mimeType: 'image/png',
  }] }))
  expect(ui.options.onOutput).toHaveBeenCalledOnce()
})

it.each(invalidations)('discards formal-source image results after a %s change', async change => {
  const assets = deferred<StoredImageAssetRecord[]>()
  const ensure = vi.fn(() => assets.promise)
  const ui = await mountController({ ensureImageAssets: ensure })
  await ui.update({
    nodes: [...ui.options.nodes, { id: 'image', type: 'imageNode', position: { x: 30000, y: 0 }, data: { assetId: 'missing' } }],
    edges: [{ id: 'input', source: 'image', target: 'source' }],
  })
  const { task } = await ui.start()
  expect(ensure).toHaveBeenCalledOnce()
  switch (change) {
    case 'project': await ui.update({ projectId: 'Q' }); break
    case 'board': await ui.update({ boardId: 'B' }); break
    case 'source-epoch': await ui.update({ sourceEpoch: 1 }); break
    case 'session': projectSaveSession.generation += 1; break
    case 'readonly': await ui.update({ isReadonly: true }); break
  }
  await act(async () => { assets.resolve([imageAsset]); await task })
  expect(ui.options.onImageAssets).not.toHaveBeenCalled()
  expect(runCodexNode).not.toHaveBeenCalled()
  expect(ui.options.onFailure).not.toHaveBeenCalled()
})

it('reports formal-source failures without submitting an input that silently drops its reference', async () => {
  const ui = await mountController({ ensureImageAssets: vi.fn(async () => { throw new Error('reference read failed') }) })
  await ui.update({
    nodes: [...ui.options.nodes, { id: 'image', type: 'imageNode', position: { x: 30000, y: 0 }, data: { assetId: 'missing' } }],
    edges: [{ id: 'input', source: 'image', target: 'source' }],
  })
  const { task } = await ui.start()
  await act(async () => task)
  expect(runCodexNode).not.toHaveBeenCalled()
  expect(ui.options.onFailure).toHaveBeenCalledWith('source', 'reference read failed', expect.any(String))
})

it.each([false, true])('handles absent formal-source records while preserving a direct image fallback (hasFallback=%s)', async hasFallback => {
  const ui = await mountController({ ensureImageAssets: vi.fn(async () => []) })
  await ui.update({
    nodes: [...ui.options.nodes, { id: 'image', type: 'imageNode', position: { x: 30000, y: 0 },
      data: { assetId: 'missing', title: 'Missing reference', ...(hasFallback ? { imageSrc: imageAsset.variants.full } : {}) } }],
    edges: [{ id: 'input', source: 'image', target: 'source' }],
  })
  vi.mocked(runCodexNode).mockResolvedValue({ ok: true, outputText: 'with fallback' })
  const { task } = await ui.start()
  await act(async () => task)
  if (hasFallback) {
    expect(runCodexNode).toHaveBeenCalledWith(expect.objectContaining({
      upstreamImages: [expect.objectContaining({ dataUrl: imageAsset.variants.full })],
    }))
    expect(ui.options.onFailure).not.toHaveBeenCalled()
  } else {
    expect(runCodexNode).not.toHaveBeenCalled()
    expect(ui.options.onFailure).toHaveBeenCalledWith('source', '参考图片读取失败：Missing reference', expect.any(String))
  }
})

it('does not publish or stage image outputs that finish downloading in an obsolete session', async () => {
  const ui = await mountController()
  await ui.update({ nodes: ui.options.nodes.map(node => ({ ...node, data: { ...node.data, outputType: 'image' } })) })
  vi.mocked(runCodexNode).mockResolvedValue({ ok: true, images: [{ url: '/generated.png', path: 'generated.png' }] })
  const images = deferred<CodexGeneratedImageOutput[]>()
  vi.mocked(createCodexImageOutputs).mockReturnValue(images.promise)
  const { task } = await ui.start()
  expect(createCodexImageOutputs).toHaveBeenCalledOnce()
  await ui.update({ boardId: 'B' })
  expect(vi.mocked(createCodexImageOutputs).mock.calls[0][0].isCurrent?.()).toBe(false)
  await act(async () => { images.resolve([{ assetId: 'late', naturalWidth: 50, naturalHeight: 50, title: '' }]); await task })
  expect(ui.options.onOutput).not.toHaveBeenCalled()
})

it('publishes successful image assets and generated node connections once', async () => {
  const ui = await mountController()
  await ui.update({ nodes: ui.options.nodes.map(node => ({ ...node, data: { ...node.data, outputType: 'image' } })) })
  vi.mocked(runCodexNode).mockResolvedValue({ ok: true, images: [{ url: '/generated.png', path: 'generated.png' }] })
  vi.mocked(createCodexImageOutputs).mockResolvedValue([{ assetId: 'new-image', naturalWidth: 100, naturalHeight: 60, title: 'Generated' }])
  const { task } = await ui.start()
  await act(async () => task)
  expect(ui.options.onOutput).toHaveBeenCalledWith(expect.objectContaining({
    imageAssetIds: ['new-image'], nodes: [expect.objectContaining({ type: 'imageNode', data: expect.objectContaining({ assetId: 'new-image', title: '' }) })],
    edges: [expect.objectContaining({ source: 'source' })],
  }))
})

it('records a failure and allows a later explicit retry without retrying automatically', async () => {
  const ui = await mountController()
  vi.mocked(runCodexNode).mockRejectedValueOnce(new Error('network failure')).mockResolvedValueOnce({ ok: true, outputText: 'retry' })
  const a = await ui.start()
  await act(async () => a.task)
  expect(ui.options.onFailure).toHaveBeenCalledWith('source', 'network failure', expect.any(String))
  expect(runCodexNode).toHaveBeenCalledTimes(1)
  const b = await ui.start()
  await act(async () => b.task)
  expect(runCodexNode).toHaveBeenCalledTimes(2)
  expect(ui.options.onOutput).toHaveBeenCalledOnce()
})

it('does not submit requests from a readonly editor or missing source', async () => {
  const ui = await mountController({ isReadonly: true })
  await ui.start()
  await ui.update({ isReadonly: false, nodes: [] })
  await ui.start()
  expect(runCodexNode).not.toHaveBeenCalled()
  expect(ui.options.onStart).not.toHaveBeenCalled()
})
