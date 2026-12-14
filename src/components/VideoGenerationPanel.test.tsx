import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Node } from 'reactflow'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { VideoGenerationPanel } from './VideoGenerationPanel'
import { normalizeVideoGeneration, generationDraftKey, type VideoGenerationData } from '../lib/jimengGeneration'
import { getJimengStatus, startJimengBridge, prepareJimengJob, submitJimengJob, inspectJimengJob } from '../lib/jimengBridgeClient'

vi.mock('../lib/jimengBridgeClient', () => ({ getJimengStatus: vi.fn(), startJimengBridge: vi.fn(), prepareJimengJob: vi.fn(), submitJimengJob: vi.fn(), inspectJimengJob: vi.fn(), downloadJimengResult: vi.fn() }))
let root: Root
let host: HTMLDivElement
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
  vi.mocked(getJimengStatus).mockResolvedValue({ installed: true, loggedIn: true, models: [{ model: 'seedance_2.0_vip', modes: [{ name: 't2v', flags: [{ flag: '--ratio', required: true, values: ['16:9'] }, { flag: '--resolution', required: true, values: ['720p'] }, { flag: '--duration', required: true, min: 4, max: 15, step: 1 }] }] }] })
  vi.mocked(startJimengBridge).mockResolvedValue()
  vi.mocked(prepareJimengJob).mockImplementation(async (jobId) => ({ jobId, state: 'quoted', maxCredits: 56 }))
  vi.mocked(submitJimengJob).mockImplementation(async (jobId) => ({ jobId, state: 'unknown' }))
})
afterEach(async () => { await act(() => root.unmount()); host.remove(); vi.useRealTimers(); vi.resetAllMocks(); vi.unstubAllGlobals() })
function Harness({ template = '角色向前走。', initialData }: { template?: string; initialData?: VideoGenerationData }) {
  const [data, setData] = useState(initialData ?? normalizeVideoGeneration(null))
  const node: Node<VideoGenerationData> = { id: 'generation', type: 'videoGeneration', position: { x: 0, y: 0 }, data }
  const source: Node = { id: 'template', type: 'editableText', position: { x: 0, y: 0 }, data: { title: '提示词模板', contentHtml: `<p>${template}</p>` } }
  return <VideoGenerationPanel sessionKey="P:B:1" node={node} nodes={[node, source]} edges={[{ id: 'edge', source: source.id, target: node.id }]} assets={{}} readOnly={false} onChange={(_, patch) => setData((previous) => ({ ...previous, ...patch }))} onResult={async () => {}} onLocate={() => {}} />
}
async function edit(value: string) {
  const editor = host.querySelector<HTMLElement>('[contenteditable="true"]')!
  await act(() => { editor.textContent = value; editor.dispatchEvent(new InputEvent('input', { bubbles: true })) })
}
it('loads a template once, preserves local edits across upstream changes and explicitly reloads', async () => {
  await act(async () => root.render(<Harness />))
  expect(host.querySelector('[role="textbox"]')?.textContent).toBe('角色向前走。')
  await edit('当前节点草稿')
  await act(async () => root.render(<Harness template="新版模板" />))
  expect(host.querySelector('[role="textbox"]')?.textContent).toBe('当前节点草稿')
  expect(host.textContent).toContain('模板已更新')
  await act(() => host.querySelector<HTMLButtonElement>('.generation-template button')!.click())
  expect(host.querySelector('[role="textbox"]')?.textContent).toBe('新版模板')
})
it('prepares a quote without submission, invalidates approval after edits, runs only on explicit confirmation', async () => {
  await act(async () => root.render(<Harness />))
  const button = host.querySelector<HTMLButtonElement>('.generation-submit')!
  expect(button.disabled).toBe(false)
  await act(async () => button.click())
  expect(prepareJimengJob).toHaveBeenCalledTimes(1)
  expect(submitJimengJob).not.toHaveBeenCalled()
  expect(button.textContent).toContain('56 积分')
  await edit('已修改提示词')
  expect(button.textContent).toBe('准备生成')
  await act(async () => button.click())
  expect(prepareJimengJob).toHaveBeenCalledTimes(2)
  expect(submitJimengJob).not.toHaveBeenCalled()
  await act(async () => button.click())
  expect(submitJimengJob).toHaveBeenCalledTimes(1)
  expect(submitJimengJob).toHaveBeenCalledWith(vi.mocked(prepareJimengJob).mock.calls[1][0], 56)
  expect(button.disabled).toBe(true)
})

it('refreshes the same repaired task, clears its old error and restores the quote without submitting', async () => {
  const data = normalizeVideoGeneration({ parts: [{ type: 'text', text: '角色向前走。' }], settings: { model: 'seedance_2.0_vip', ratio: '16:9', resolution: '720p', duration: 5 } })
  const jobId = '40cc0796-5cda-47e3-b06e-19512a42f20d'
  data.jobs = [{ jobId, state: 'failed', error: 'CLI 请求中断', draftKey: generationDraftKey(data.parts, data.settings, []) }]
  vi.mocked(inspectJimengJob).mockResolvedValue({ jobId, state: 'quoted', maxCredits: 70, nodeId: 'node_w7etg0vc3a' })
  await act(async () => root.render(<Harness initialData={data} />))
  expect(host.textContent).toContain('CLI 请求中断')
  const refresh = Array.from(host.querySelectorAll('button')).find((button) => button.textContent === '重新检查本次任务')!
  await act(async () => refresh.click())
  expect(inspectJimengJob).toHaveBeenCalledWith(jobId)
  expect(host.textContent).not.toContain('CLI 请求中断')
  expect(host.querySelector('.generation-submit')?.textContent).toContain('70 积分')
  expect(prepareJimengJob).not.toHaveBeenCalled()
  expect(submitJimengJob).not.toHaveBeenCalled()
})

it('waits for explicit startup, then refreshes status without creating or resubmitting a task', async () => {
  vi.useFakeTimers()
  vi.mocked(getJimengStatus).mockRejectedValueOnce(new Error('service stopped'))
  await act(async () => root.render(<Harness />))
  expect(host.textContent).toContain('点击“启动即梦”')
  await act(async () => { await vi.advanceTimersByTimeAsync(60000) })
  expect(getJimengStatus).toHaveBeenCalledTimes(1)
  expect(startJimengBridge).not.toHaveBeenCalled()
  expect(host.querySelector<HTMLButtonElement>('.generation-submit')!.disabled).toBe(true)
  await act(async () => host.querySelector<HTMLButtonElement>('.generation-start')!.click())
  expect(startJimengBridge).toHaveBeenCalledTimes(1)
  expect(getJimengStatus).toHaveBeenCalledTimes(2)
  expect(host.textContent).toContain('即梦已连接')
  expect(host.querySelector<HTMLButtonElement>('.generation-submit')!.disabled).toBe(false)
  expect(prepareJimengJob).not.toHaveBeenCalled()
  expect(submitJimengJob).not.toHaveBeenCalled()
})

it('blocks generation and repeated startup until readiness is verified; keeps draft and task identity', async () => {
  const data = normalizeVideoGeneration({ parts: [{ type: 'text', text: '保留草稿' }], settings: { model: 'seedance_2.0_vip', ratio: '16:9', resolution: '720p', duration: 5 } })
  data.jobs = [{ jobId: 'original-job', state: 'quoted', maxCredits: 56, draftKey: generationDraftKey(data.parts, data.settings, []) }]
  let ready!: () => void
  vi.mocked(startJimengBridge).mockImplementation(() => new Promise<void>((resolve) => { ready = resolve }))
  await act(async () => root.render(<Harness initialData={data} />))
  const start = host.querySelector<HTMLButtonElement>('.generation-start')!
  const generate = host.querySelector<HTMLButtonElement>('.generation-submit')!
  await act(() => { start.click(); start.click(); generate.click() })
  expect(startJimengBridge).toHaveBeenCalledTimes(1)
  expect(start.disabled).toBe(true)
  expect(generate.disabled).toBe(true)
  await act(async () => ready())
  expect(host.querySelector('[role="textbox"]')?.textContent).toBe('保留草稿')
  expect(generate.textContent).toContain('56 积分')
  expect(generate.disabled).toBe(false)
  expect(prepareJimengJob).not.toHaveBeenCalled()
  expect(submitJimengJob).not.toHaveBeenCalled()
  await act(async () => generate.click())
  expect(submitJimengJob).toHaveBeenCalledWith('original-job', 56)
})

it('shows startup failure and permits an explicit retry while generation stays disabled', async () => {
  vi.mocked(getJimengStatus).mockRejectedValueOnce(new Error('stopped'))
  vi.mocked(startJimengBridge).mockRejectedValueOnce(new Error('启动失败：端口被占用'))
  await act(async () => root.render(<Harness />))
  const start = host.querySelector<HTMLButtonElement>('.generation-start')!
  await act(async () => start.click())
  expect(host.textContent).toContain('启动失败：端口被占用')
  expect(start.disabled).toBe(false)
  expect(host.querySelector<HTMLButtonElement>('.generation-submit')!.disabled).toBe(true)
  await act(async () => start.click())
  expect(host.textContent).toContain('即梦已连接')
  expect(prepareJimengJob).not.toHaveBeenCalled()
  expect(submitJimengJob).not.toHaveBeenCalled()
})

it('shows expired authorization separately from a service outage', async () => {
  vi.mocked(getJimengStatus).mockResolvedValue({ installed: true, loggedIn: false, models: [], error: '即梦授权已过期或尚未登录，请完成 CLI 登录授权后重新检查。' })
  await act(async () => root.render(<Harness />))
  expect(host.textContent).toContain('需要登录授权')
  expect(host.textContent).not.toContain('本地服务暂不可用')
  expect(host.querySelector<HTMLButtonElement>('.generation-submit')?.disabled).toBe(true)
})
