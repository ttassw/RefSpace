import { BridgeRequestError } from '../lib/bridgeRuntimeConfig'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Edge, Node } from 'reactflow'
import type { StoredImageAssetRecord } from '../lib/imageAssetStorage'
import { connectedGenerationNodes, generationDraftKey, missingPromptReferences, normalizeVideoGeneration, textNodePlainText, type GenerationImage, type GenerationJob, type VideoGenerationData } from '../lib/jimengGeneration'
import { downloadJimengResult, startJimengBridge, getJimengStatus, inspectJimengJob, prepareJimengJob, submitJimengJob, type JimengStatus } from '../lib/jimengBridgeClient'
import { GenerationPromptEditor } from './GenerationPromptEditor'
import './video-generation.css'

type Props = {
  sessionKey: string
  node: Node<VideoGenerationData>; nodes: Node[]; edges: Edge[]; assets: Record<string, StoredImageAssetRecord>; readOnly: boolean
  onChange: (nodeId: string, patch: Partial<VideoGenerationData>) => void
  onResult: (nodeId: string, jobId: string, blob: Blob) => Promise<void>
  onLocate: (nodeId: string) => void
}
const names: Record<string, string> = { 'seedance_2.0_vip': '即梦 Seedance 2.0 VIP', 'seedance_2.0_fast_vip': '即梦 Seedance 2.0 Fast VIP', 'seedance_2.0_mini': '即梦 Seedance 2.0 Mini', 'seedance_2.5': '即梦 Seedance 2.5', 'happyhorse_1.1': 'HappyHorse 1.1', seedance_pro_fast: 'Seedance Pro Fast', 'wan_3.0': 'Wan 3.0' }

export function VideoGenerationPanel({ sessionKey, node, nodes, edges, assets, readOnly, onChange, onResult, onLocate }: Props) {
  const data = normalizeVideoGeneration(node.data)
  const dataRef = useRef(data); dataRef.current = data
  const callbacks = useRef({ onChange, onResult }); callbacks.current = { onChange, onResult }
  const [status, setStatus] = useState<JimengStatus | null>(null)
  const [message, setMessage] = useState('')
  const [connectionMessage, setConnectionMessage] = useState('')
  const statusCheckPending = useRef(false)
  const mounted = useRef(false)
  const context = useRef({ sessionKey, nodeId: node.id, readOnly })
  context.current = { sessionKey, nodeId: node.id, readOnly }
  function operationGuard(jobId?: string) {
    const origin = context.current
    return () => mounted.current && !context.current.readOnly
      && context.current.sessionKey === origin.sessionKey && context.current.nodeId === origin.nodeId
      && (!jobId || dataRef.current.jobs.some(job => job.jobId === jobId))
  }

  const [checking, setChecking] = useState(true)
  const [starting, setStarting] = useState(false)
  const startPending = useRef(false)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [expanded, setExpanded] = useState(false)
  const importing = useRef(new Set<string>())
  const queryVersions = useRef(new Map<string, symbol>())
  const connected = connectedGenerationNodes(nodes, edges, node.id)
  const templates = connected.filter((n) => n.type === 'editableText').map((n) => ({ nodeId: n.id, text: textNodePlainText(n), title: n.data.title || '文本模板' }))
  const images: GenerationImage[] = useMemo(() => connected.filter((n) => n.type === 'imageNode').map((n, index) => {
    const asset = assets[n.data.assetId]
    return { nodeId: n.id, assetId: n.data.assetId || '', title: n.data.title || `图片${index + 1}`, preview: asset?.variants.thumb || n.data.imageSrc || '', full: asset?.variants.full || n.data.imageSrc || '' }
  // Nodes and assets are the authoritative inputs; do not derive binding from display order.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [nodes, edges, assets, node.id])
  const mode = images.length ? 'm2v' : 't2v'
  const models = status?.models.filter((m) => m.modes.some((x) => x.name === mode)) ?? []
  const specification = models.find((m) => m.model === data.settings.model)?.modes.find((m) => m.name === mode)
  const flag = (name: string) => specification?.flags?.find((f) => f.flag === name)
  const draftKey = generationDraftKey(data.parts, data.settings, images)
  const latest = data.jobs.at(-1)
  const quoted = latest?.state === 'quoted' && latest.draftKey === draftKey
  const recovering = latest && ['preparing', 'submitted', 'running', 'unknown'].includes(latest.state)
  const missing = missingPromptReferences(data.parts, images)
  const text = data.parts.map((p) => p.type === 'text' ? p.text : '图片引用').join('')
  const limits = specification?.references?.types.find((t) => t.mediaType === 'image')
  const reason = missing.length ? '有图片引用已断开或素材已替换，请修复标签。' : images.some((i) => !i.assetId || !i.full) ? '图片素材正在加载或已缺失。' : limits && images.length > limits.max ? `当前模型最多接入 ${limits.max} 张图片。` : !text.trim() ? '请先填写提示词。' : !specification ? '请选择当前可用的视频模型。' : flag('--prompt')?.maxLength && text.length > flag('--prompt')!.maxLength! ? '提示词超出当前模型长度限制。' : ''
  const locked = readOnly || busy || !!recovering
  const templateKey = JSON.stringify(templates.map(({ nodeId, text: value }) => ({ nodeId, text: value })))

  const checkStatus = useCallback(async (showChecking = true) => {
    if (statusCheckPending.current) return
    statusCheckPending.current = true
    if (showChecking) setChecking(true)
    try {
      const next = await getJimengStatus()
      if (mounted.current) { setStatus(next); setConnectionMessage('') }
    } catch (error) {
      if (mounted.current) {
        setStatus(null)
        setConnectionMessage(error instanceof BridgeRequestError && error.status === 403
          ? '当前页面未通过本地服务的来源校验。请从项目启动入口打开画布。'
          : '即梦服务未连接，点击“启动即梦”后再生成。')
      }
    } finally { statusCheckPending.current = false; if (mounted.current) setChecking(false) }
  }, [])
  useEffect(() => {
    mounted.current = true
    void checkStatus()
    return () => { mounted.current = false }
  }, [checkStatus])
  async function startService() {
    if (readOnly || startPending.current || statusCheckPending.current || busyRef.current) return
    startPending.current = true; setStarting(true); setConnectionMessage(''); setStatus(null)
    try {
      await startJimengBridge()
      if (mounted.current) await checkStatus()
    } catch (error) {
      if (mounted.current) setConnectionMessage(error instanceof Error ? error.message : '即梦启动失败，请重试。')
    } finally { startPending.current = false; if (mounted.current) setStarting(false) }
  }
  useEffect(() => {
    if (readOnly || data.parts.length || data.templates.length || !templates.length) return
    onChange(node.id, { parts: [{ type: 'text', text: templates.map((t) => t.text).join('\n\n') }], templates: templates.map(({ nodeId, text: value }) => ({ nodeId, text: value })) })
    // Only load a connected template into an untouched draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templateKey, node.id])
  useEffect(() => {
    if (!models.length || readOnly || locked) return
    const model = models.find((m) => m.model === data.settings.model) ?? models.find((m) => m.model === 'seedance_2.0_vip') ?? models[0]
    const spec = model.modes.find((m) => m.name === mode)!
    const values = (name: string) => spec.flags?.find((f) => f.flag === name)?.values
    const duration = spec.flags?.find((f) => f.flag === '--duration')
    const next = { ...data.settings, model: model.model, ratio: values('--ratio')?.includes(data.settings.ratio) ? data.settings.ratio : values('--ratio')?.[0] || data.settings.ratio, resolution: values('--resolution')?.includes(data.settings.resolution) ? data.settings.resolution : values('--resolution')?.[0] || data.settings.resolution, duration: Math.max(duration?.min ?? 1, Math.min(duration?.max ?? 15, data.settings.duration)) }
    if (JSON.stringify(next) !== JSON.stringify(data.settings)) onChange(node.id, { settings: next })
    // Changes follow the live model specification, never an old CLI's parameter list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, mode, data.settings, locked])

  function updateJob(job: GenerationJob) {
    const jobs = dataRef.current.jobs
    const next = jobs.some((j) => j.jobId === job.jobId) ? jobs.map((j) => j.jobId === job.jobId ? { ...j, ...job } : j) : [...jobs, job]
    dataRef.current = { ...dataRef.current, jobs: next }
    callbacks.current.onChange(node.id, { jobs: next })
  }
  async function retrieve(job: GenerationJob) {
    if (job.resultNodeId || importing.current.has(job.jobId)) return
    importing.current.add(job.jobId)
    const isCurrent = operationGuard(job.jobId)
    try {
      const blob = await downloadJimengResult(job.jobId)
      if (isCurrent()) await callbacks.current.onResult(node.id, job.jobId, blob)
    }
    finally { importing.current.delete(job.jobId) }
  }
  async function inspect(job: GenerationJob) {
    const scopeIsCurrent = operationGuard(job.jobId)
    const requestId = Symbol(job.jobId)
    queryVersions.current.set(job.jobId, requestId)
    const isCurrent = () => scopeIsCurrent() && queryVersions.current.get(job.jobId) === requestId
    try {
      const result = await inspectJimengJob(job.jobId)
      if (!isCurrent()) return
      const next = { ...job, ...result, error: result.error }; setMessage(''); updateJob(next)
      if (next.state === 'succeeded' && !next.resultNodeId) await retrieve(next)
    } catch (error) {
      if (isCurrent()) setMessage(error instanceof Error ? error.message : '查询失败，请稍后继续查询同一次任务。')
    }
  }
  useEffect(() => {
    if (!latest || readOnly) return
    if (latest.state === 'succeeded' && !latest.resultNodeId) { void inspect(latest); return }
    if (!['submitted', 'running'].includes(latest.state)) return
    let cancelled = false; let timer: ReturnType<typeof setTimeout>
    const poll = async () => { if (cancelled) return; await inspect(latest); if (!cancelled) timer = setTimeout(poll, 8000) }
    timer = setTimeout(poll, 3000)
    return () => { cancelled = true; clearTimeout(timer) }
    // Persisted job identity survives closing the panel and reloading a board.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latest?.jobId, latest?.state, latest?.resultNodeId, sessionKey, readOnly])

  async function generate() {
    if (readOnly || busyRef.current || startPending.current || statusCheckPending.current || recovering || reason || !status?.loggedIn) return
    busyRef.current = true; setBusy(true); setMessage('')
    let job: GenerationJob = quoted ? latest! : { jobId: crypto.randomUUID(), state: 'preparing', draftKey, inputSnapshot: { parts: structuredClone(data.parts), settings: { ...data.settings }, images: images.map(({ nodeId, assetId, title }) => ({ nodeId, assetId, title })) } }
    updateJob(job)
    const isCurrent = operationGuard(job.jobId)
    const isActive = operationGuard()
    try {
      if (quoted) {
        if (!Number.isSafeInteger(job.maxCredits)) throw new Error('报价不可用，请重新准备。')
        job = { ...job, ...await submitJimengJob(job.jobId, job.maxCredits!) }; if (isCurrent()) updateJob(job)
      } else {
        job = { ...job, ...await prepareJimengJob(job.jobId, data.title, data.parts, data.settings, images) }; if (isCurrent()) updateJob(job)
      }
    } catch (error) { if (isCurrent()) updateJob({ ...job, state: error instanceof BridgeRequestError && [400, 401, 403, 404, 413].includes(error.status ?? 0) ? 'failed' : 'unknown', error: error instanceof Error ? error.message : '结果待确认，请继续查询本次任务。' }) }
    finally { if (isActive()) { busyRef.current = false; setBusy(false) } }
  }
  return <section className={`video-generation-panel${expanded ? ' video-generation-panel--expanded' : ''}`} aria-label="即梦视频生成面板" onMouseDown={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}>
    <header><input aria-label="生成节点名称" value={data.title} disabled={locked} onChange={(e) => onChange(node.id, { title: e.target.value })} /><span>{starting ? '正在启动…' : checking ? '检查连接…' : !status ? '待启动' : !status.installed ? 'CLI 不可用' : status.loggedIn ? '即梦已连接' : '需要登录授权'}</span><button className="generation-start" type="button" disabled={readOnly || starting || checking || busy} onClick={() => void startService()}>{starting ? '启动中…' : status ? '检查即梦' : '启动即梦'}</button><button type="button" onClick={() => setExpanded((x) => !x)}>{expanded ? '收起' : '展开'}</button></header>
    {templates.length ? <div className="generation-template"><span>模板：{templates.map((t) => t.title).join('、')}{JSON.stringify(data.templates) !== templateKey ? ' · 模板已更新' : ''}</span><button type="button" disabled={locked} onClick={() => onChange(node.id, { parts: [{ type: 'text', text: templates.map((t) => t.text).join('\n\n') }], templates: templates.map(({ nodeId, text: value }) => ({ nodeId, text: value })) })}>重新载入模板</button><small>当前编辑只影响这个视频</small></div> : null}
    <GenerationPromptEditor onLocate={onLocate} parts={data.parts} images={images} disabled={locked} onChange={(parts) => onChange(node.id, { parts })} />
    <footer>
      <select aria-label="视频模型" disabled={locked} value={data.settings.model} onChange={(e) => onChange(node.id, { settings: { ...data.settings, model: e.target.value } })}><option value="">选择模型</option>{models.map((m) => <option key={m.model} value={m.model}>{names[m.model] || m.model}</option>)}</select>
      <span className="generation-mode">{mode === 'm2v' ? '全能参考' : '文生视频'}</span>
      <select aria-label="视频比例" disabled={locked} value={data.settings.ratio} onChange={(e) => onChange(node.id, { settings: { ...data.settings, ratio: e.target.value } })}>{(flag('--ratio')?.values ?? [data.settings.ratio]).map((v) => <option key={v}>{v}</option>)}</select>
      <select aria-label="视频分辨率" disabled={locked} value={data.settings.resolution} onChange={(e) => onChange(node.id, { settings: { ...data.settings, resolution: e.target.value } })}>{(flag('--resolution')?.values ?? [data.settings.resolution]).map((v) => <option key={v}>{v}</option>)}</select>
      <label className="generation-duration"><input aria-label="视频时长" type="number" min={flag('--duration')?.min ?? 1} max={flag('--duration')?.max ?? 15} step={flag('--duration')?.step ?? 1} value={data.settings.duration} disabled={locked} onChange={(e) => onChange(node.id, { settings: { ...data.settings, duration: Number(e.target.value) } })} />秒</label>
      <button className="generation-submit" type="button" disabled={locked || starting || checking || !!reason || !status?.loggedIn} onClick={() => void generate()}>{busy ? '准备中…' : quoted ? `确认生成 · ${latest!.maxCredits} 积分` : '准备生成'}</button>
    </footer>
    <div className="generation-feedback" role="status">{(starting ? '正在启动本地服务并检查登录与可用模型…' : '') || connectionMessage || message || status?.error || latest?.error || (checking ? '正在读取 CLI 和可用模型…' : reason) || (latest?.state === 'quoted' ? `报价已准备：最多 ${latest.maxCredits} 积分。点击确认生成才会提交。` : latest?.state === 'running' || latest?.state === 'submitted' ? '视频正在生成，可关闭面板后继续查询。' : latest?.state === 'succeeded' ? latest.resultNodeId ? '视频已回到画布，本次提示词、素材与参数已保留。' : '视频已生成，等待取回。' : latest?.state === 'unknown' ? '提交结果待确认，请查询同一次任务。' : '')}</div>
    {latest?.state === 'succeeded' && !latest.resultNodeId ? <button type="button" onClick={() => void inspect(latest)}>重新取回视频</button> : null}
    {latest?.state === 'failed' ? <button type="button" disabled={busy} onClick={() => void inspect(latest)}>重新检查本次任务</button> : null}
    {recovering ? <button type="button" disabled={busy} onClick={() => void inspect(latest!)}>继续查询本次任务</button> : null}
    {data.jobs.length > 1 ? <details className="generation-history"><summary>生成记录 · {data.jobs.length} 次</summary>{data.jobs.map((j, index) => <div key={j.jobId}><span>第 {index + 1} 次 · {j.state === 'succeeded' ? '已完成' : j.state === 'quoted' ? '待确认' : j.state === 'failed' ? '失败' : '待查询'}</span>{j.resultNodeId ? <button type="button" onClick={() => onLocate(j.resultNodeId!)}>查看视频</button> : <button type="button" onClick={() => void inspect(j)}>查询记录</button>}</div>)}</details> : null}
  </section>
}
