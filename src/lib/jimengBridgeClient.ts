import { bridgeFetch, bridgeRequest, getBridgeRuntime, clearBridgeRuntimeConfigCache, BridgeRequestError, isCoreOnlyBuild } from './bridgeRuntimeConfig'
import type { GenerationImage, GenerationJob, GenerationSettings, PromptPart, VideoModel } from './jimengGeneration'

const options = { bridgeName: 'jimeng' as const, defaultBaseUrl: 'http://127.0.0.1:3213', retryDelaysMs: [] }
export type RemoteGenerationJob = Omit<GenerationJob, 'draftKey' | 'inputSnapshot' | 'resultNodeId'>
export type JimengStatus = { installed: boolean; loggedIn: boolean; version?: string; error?: string; models: VideoModel[] }
export async function startJimengBridge(): Promise<void> {
  if (isCoreOnlyBuild()) throw new BridgeRequestError('此版本不包含本地集成服务。', { status: 503 })
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 40000)
  try {
    const response = await fetch('/__flow-whiteboard/jimeng/start', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
    })
    const result = await response.json().catch(() => null)
    if (!response.ok || result?.ready !== true) {
      throw new BridgeRequestError(result?.error || '启动接口不可用，请从更新后的项目启动入口打开画布。', { status: response.status })
    }
    clearBridgeRuntimeConfigCache()
  } catch (error) {
    if (error instanceof BridgeRequestError) throw error
    throw new BridgeRequestError(controller.signal.aborted ? '启动检查超时，请再次点击启动以检查当前服务。' : '无法连接项目启动服务，请重新打开项目启动入口。', { code: controller.signal.aborted ? 'timeout' : 'network' })
  } finally { window.clearTimeout(timer) }
}
export function getJimengStatus() { return bridgeRequest<JimengStatus>('/status', { ...options, timeoutMs: 20000, retryDelaysMs: [400, 1000], refreshRuntimeOnRetry: true }) }
export function prepareJimengJob(jobId: string, title: string, parts: PromptPart[], settings: GenerationSettings, images: GenerationImage[]) {
  return bridgeRequest<RemoteGenerationJob>('/prepare', { ...options, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jobId, title, parts, settings, images: images.map(({ nodeId, assetId, title: imageTitle, full }) => ({ nodeId, assetId, title: imageTitle, dataUrl: full })) }), timeoutMs: 180000 })
}
export function submitJimengJob(jobId: string, creditCeiling: number) {
  return bridgeRequest<RemoteGenerationJob>('/generate', { ...options, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jobId, creditCeiling }), timeoutMs: 180000 })
}
export function inspectJimengJob(jobId: string) { return bridgeRequest<RemoteGenerationJob>(`/jobs/${encodeURIComponent(jobId)}`, { ...options, timeoutMs: 30000 }) }
export async function downloadJimengResult(jobId: string): Promise<Blob> {
  const runtime = await getBridgeRuntime('jimeng')
  const response = await bridgeFetch(`${runtime?.baseUrl ?? options.defaultBaseUrl}/results/${encodeURIComponent(jobId)}`, 'jimeng', { timeoutMs: 180000 })
  if (!response.ok) throw new Error('视频下载失败，可稍后重新取回同一次结果。')
  return response.blob()
}
