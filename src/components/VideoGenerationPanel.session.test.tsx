import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Node } from 'reactflow'
import { VideoGenerationPanel } from './VideoGenerationPanel'
import { normalizeVideoGeneration, type VideoGenerationData } from '../lib/jimengGeneration'
import { downloadJimengResult, inspectJimengJob } from '../lib/jimengBridgeClient'

vi.mock('../lib/jimengBridgeClient', () => ({
  getJimengStatus: vi.fn(async () => ({ installed: true, loggedIn: false, models: [] })),
  startJimengBridge: vi.fn(), prepareJimengJob: vi.fn(), submitJimengJob: vi.fn(),
  inspectJimengJob: vi.fn(), downloadJimengResult: vi.fn(),
}))

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(yes => { resolve = yes })
  return { promise, resolve }
}
let host: HTMLDivElement, root: Root
let source: Node<VideoGenerationData>, sessionKey: string, readOnly: boolean
const onChange = vi.fn(), onResult = vi.fn(async () => {})
beforeEach(() => {
  vi.clearAllMocks()
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
  sessionKey = 'P:B:1'; readOnly = false
  source = { id: 'generation', type: 'videoGeneration', position: { x: 0, y: 0 }, data: normalizeVideoGeneration({
    jobs: [{ jobId: 'job', state: 'unknown', draftKey: 'draft' }],
  }) }
})
afterEach(async () => { await act(() => root.unmount()); host.remove() })
async function render() {
  await act(() => root.render(<VideoGenerationPanel sessionKey={sessionKey} node={source} nodes={[source]}
    edges={[]} assets={{}} readOnly={readOnly} onChange={onChange} onResult={onResult} onLocate={vi.fn()} />))
}
async function inspect() {
  const button = [...host.querySelectorAll('button')].find(el => el.textContent === '继续查询本次任务')!
  await act(() => button.click())
}

it('publishes a completed query only to the current task', async () => {
  const query = deferred<Awaited<ReturnType<typeof inspectJimengJob>>>()
  vi.mocked(inspectJimengJob).mockReturnValue(query.promise)
  await render(); await inspect()
  await act(async () => query.resolve({ jobId: 'job', state: 'running' }))
  expect(onChange).toHaveBeenCalledWith('generation', { jobs: [expect.objectContaining({ jobId: 'job', state: 'running' })] })
})

it.each(['reload', 'delete-task', 'readonly'])('ignores an in-flight query after %s', async reason => {
  const query = deferred<Awaited<ReturnType<typeof inspectJimengJob>>>()
  vi.mocked(inspectJimengJob).mockReturnValue(query.promise)
  await render(); await inspect()
  if (reason === 'reload') sessionKey = 'P:B:2'
  if (reason === 'delete-task') source = { ...source, data: { ...source.data, jobs: [] } }
  if (reason === 'readonly') readOnly = true
  await render()
  await act(async () => query.resolve({ jobId: 'job', state: 'succeeded' }))
  expect(onChange).not.toHaveBeenCalled()
  expect(downloadJimengResult).not.toHaveBeenCalled()
  expect(onResult).not.toHaveBeenCalled()
})

it('does not import a downloaded result after the source session changes', async () => {
  vi.mocked(inspectJimengJob).mockResolvedValue({ jobId: 'job', state: 'succeeded' })
  const download = deferred<Blob>(); vi.mocked(downloadJimengResult).mockReturnValue(download.promise)
  await render(); await inspect()
  expect(downloadJimengResult).toHaveBeenCalledWith('job')
  sessionKey = 'P:B:2'; await render()
  await act(async () => download.resolve(new Blob(['video'], { type: 'video/mp4' })))
  expect(onResult).not.toHaveBeenCalled()
})

it('does not publish a query from a closed panel', async () => {
  const query = deferred<Awaited<ReturnType<typeof inspectJimengJob>>>()
  vi.mocked(inspectJimengJob).mockReturnValue(query.promise)
  await render(); await inspect()
  await act(() => root.render(null))
  await act(async () => query.resolve({ jobId: 'job', state: 'running' }))
  expect(onChange).not.toHaveBeenCalled()
})


it('imports a completed download once when the succeeded effect queries the same task again', async () => {
  vi.mocked(inspectJimengJob).mockResolvedValue({ jobId: 'job', state: 'succeeded' })
  const download = deferred<Blob>(); vi.mocked(downloadJimengResult).mockReturnValue(download.promise)
  function LivePanel() {
    const [node, setNode] = useState(source)
    return <VideoGenerationPanel sessionKey={sessionKey} node={node} nodes={[node]} edges={[]} assets={{}}
      readOnly={false} onResult={onResult} onLocate={vi.fn()}
      onChange={(_id, patch) => { onChange(_id, patch); setNode(current => ({ ...current, data: { ...current.data, ...patch } })) }} />
  }
  await act(() => root.render(<LivePanel />))
  await inspect()
  expect(inspectJimengJob).toHaveBeenCalledTimes(2)
  expect(downloadJimengResult).toHaveBeenCalledTimes(1)
  await act(async () => download.resolve(new Blob(['video'], { type: 'video/mp4' })))
  expect(onResult).toHaveBeenCalledTimes(1)
})

it('ignores an older status response after a newer query has finished', async () => {
  const older = deferred<Awaited<ReturnType<typeof inspectJimengJob>>>()
  const newer = deferred<Awaited<ReturnType<typeof inspectJimengJob>>>()
  vi.mocked(inspectJimengJob).mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise)
  await render(); await inspect(); await inspect()
  await act(async () => newer.resolve({ jobId: 'job', state: 'running' }))
  await act(async () => older.resolve({ jobId: 'job', state: 'submitted' }))
  expect(onChange).toHaveBeenCalledTimes(1)
  expect(onChange.mock.calls[0][1].jobs[0].state).toBe('running')
})
