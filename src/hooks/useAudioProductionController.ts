import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { Node } from 'reactflow'
import { createAudioAsset } from '../lib/audioAssetStorage'
import { getAudioGenerationProvider } from '../lib/audioGenerationProvider'
import { normalizeAudioProduction, type AudioCandidate, type AudioProductionData, type AudioProductionJob } from '../lib/audioProductionTypes'
import { currentSaveSessionId, isCurrentSaveSession } from '../lib/projectSaveSession'

type Options = {
  projectId: string; boardId: string; sourceEpoch: number; isReadonly: boolean; nodes: Node[]
  onChange: (nodeId: string, patch: Partial<AudioProductionData>) => void
}
type Operation = { abort: AbortController; sessionId: string; signature: string }
const inputSignature = (data: AudioProductionData) => JSON.stringify([data.kind, data.drafts])

// External work lives with the board session, rather than the lifetime of a dialog.
export function useAudioProductionController(options: Options) {
  const currentRef = useRef(options)
  const lifetimeRef = useRef({ alive: false })
  const operations = useRef(new Map<string, Operation>())
  const [busy, setBusy] = useState<string[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const { projectId, boardId, sourceEpoch, isReadonly } = options
  useLayoutEffect(() => {
    const lifetime = { alive: true }
    const map = operations.current
    lifetimeRef.current = lifetime; setBusy([]); setErrors({})
    return () => { lifetime.alive = false; for (const operation of map.values()) operation.abort.abort(); map.clear() }
  }, [projectId, boardId, sourceEpoch, isReadonly])
  useLayoutEffect(() => {
    currentRef.current = options
    for (const [id, operation] of operations.current) {
      const source = options.nodes.find(node => node.id === id && node.type === 'audioProduction')
      if (!source || inputSignature(normalizeAudioProduction(source.data)) !== operation.signature) {
        operation.abort.abort(); operations.current.delete(id); setBusy(current => current.filter(item => item !== id))
      }
    }
  }, [options])

  const perform = useCallback(async (nodeId: string, action: 'import' | 'generate' | 'resume', file?: File) => {
    const context = currentRef.current
    const source = context.nodes.find(node => node.id === nodeId && node.type === 'audioProduction')
    const lifetime = lifetimeRef.current
    const sessionId = currentSaveSessionId()
    const prior = operations.current.get(nodeId)
    if (prior && prior.sessionId !== sessionId) { prior.abort.abort(); operations.current.delete(nodeId) }
    if (!source || context.isReadonly || !lifetime.alive || !isCurrentSaveSession(context.projectId, sessionId) || operations.current.has(nodeId)) return
    const data = normalizeAudioProduction(source.data)
    const operation = { abort: new AbortController(), sessionId, signature: inputSignature(data) }
    operations.current.set(nodeId, operation); setBusy(current => [...current, nodeId]); setErrors(current => ({ ...current, [nodeId]: '' }))
    const isCurrent = () => {
      const current = currentRef.current
      const node = current.nodes.find(item => item.id === nodeId && item.type === 'audioProduction')
      return lifetime.alive && !operation.abort.signal.aborted && operations.current.get(nodeId) === operation &&
        isCurrentSaveSession(context.projectId, sessionId) && current.projectId === context.projectId && current.boardId === context.boardId && current.sourceEpoch === context.sourceEpoch && !current.isReadonly && !!node && inputSignature(normalizeAudioProduction(node.data)) === operation.signature
    }
    const change = (patch: Partial<AudioProductionData>) => { if (isCurrent()) currentRef.current.onChange(nodeId, patch) }
    try {
      let candidateFile = file
      let duration: number | undefined, voiceId: string | undefined
      let resultJob: AudioProductionJob | undefined
      let candidateId = `local-${crypto.randomUUID()}`
      if (action !== 'import') {
        const provider = getAudioGenerationProvider()
        if (!provider || !provider.capabilities.kinds.includes(action === 'resume' ? data.job?.kind ?? data.kind : data.kind)) throw new Error('尚未配置支持此类型的音频服务。')
        if (action === 'generate' && !data.drafts[data.kind].prompt.trim()) throw new Error('请先填写制作描述。')
        if (action === 'generate' && data.kind === 'voice-design' && !data.drafts[data.kind].previewText.trim()) throw new Error('请填写音色试听文本。')
        const submitted = action === 'resume' ? data.job : await provider.submit({ kind: data.kind, draft: data.drafts[data.kind], idempotencyKey: crypto.randomUUID() }, operation.abort.signal)
        if (!isCurrent()) return
        if (!submitted?.id || (action === 'resume' && data.job?.providerId !== provider.id)) throw new Error('原任务服务不可用，不能恢复查询。')
        const job = { id: submitted.id, providerId: provider.id, kind: action === 'resume' ? data.job!.kind : data.kind, status: 'queued' as const }
        resultJob = job
        change({ job })
        const deadline = Date.now() + 150_000
        let status = await provider.getStatus(job.id, operation.abort.signal)
        while (isCurrent() && (status === 'queued' || status === 'running')) {
          change({ job: { ...job, status } })
          if (Date.now() > deadline) throw new Error('查询已暂停，服务任务可能仍在运行。请使用“查询原任务”，不要重复生成。')
          await new Promise<void>((resolve, reject) => {
            const stop = () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')) }
            const timer = setTimeout(() => { operation.abort.signal.removeEventListener('abort', stop); resolve() }, 1500)
            operation.abort.signal.addEventListener('abort', stop, { once: true })
          })
          if (!isCurrent()) return
          status = await provider.getStatus(job.id, operation.abort.signal)
        }
        if (!isCurrent()) return
        if (status === 'failed') { change({ job: { ...job, status: 'failed', error: '音频服务返回任务失败。' } }); throw new Error('音频服务返回任务失败。') }
        const result = await provider.getResult(job.id, operation.abort.signal)
        if (!isCurrent()) return
        candidateFile = result.file; duration = result.duration; voiceId = result.voiceId
        candidateId = `${provider.id}:${job.id}`
        if (normalizeAudioProduction(currentRef.current.nodes.find(node => node.id === nodeId)!.data).candidates.some(candidate => candidate.id === candidateId)) {
          change({ job: { ...job, status: 'succeeded' } }); return
        }
      }
      if (!candidateFile || !isCurrent()) return
      const asset = await createAudioAsset(candidateFile)
      if (!isCurrent()) return
      const latest = normalizeAudioProduction(currentRef.current.nodes.find(node => node.id === nodeId)!.data)
      const candidate: AudioCandidate = { id: candidateId, assetId: asset.id, fileName: asset.fileName, relativePath: asset.relativePath, kind: action === 'resume' ? data.job!.kind : data.kind, duration, voiceId }
      change({ candidates: [...latest.candidates, candidate], ...(resultJob ? { job: { ...resultJob, status: 'succeeded' } } : {}) })
    } catch (error) {
      if (isCurrent()) setErrors(current => ({ ...current, [nodeId]: error instanceof Error ? error.message : '音频制作失败' }))
    } finally {
      if (operations.current.get(nodeId) === operation) {
        operations.current.delete(nodeId)
        if (lifetime.alive) setBusy(current => current.filter(id => id !== nodeId))
      }
    }
  }, [])
  return { busy, errors, importFile: (nodeId: string, file: File) => perform(nodeId, 'import', file), generate: (nodeId: string) => perform(nodeId, 'generate'), resume: (nodeId: string) => perform(nodeId, 'resume') }
}
