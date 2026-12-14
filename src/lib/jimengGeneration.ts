import type { Edge, Node } from 'reactflow'

export type PromptPart = { type: 'text'; text: string } | { type: 'image'; id: string; nodeId: string; assetId: string }
export type GenerationSettings = { model: string; ratio: string; resolution: string; duration: number }
export type GenerationJob = {
  jobId: string; projectId?: string; nodeId?: string; submitId?: string; webUrl?: string
  state: 'preparing' | 'quoted' | 'submitted' | 'running' | 'succeeded' | 'failed' | 'unknown'
  maxCredits?: number; error?: string; resourceId?: string; resultNodeId?: string; draftKey: string
  inputSnapshot?: { parts: PromptPart[]; settings: GenerationSettings; images: { nodeId: string; assetId: string; title: string }[] }
}
export type VideoGenerationData = {
  kind: 'videoGeneration'; title: string; parts: PromptPart[]; settings: GenerationSettings
  templates: { nodeId: string; text: string }[]; jobs: GenerationJob[]
}
export type GenerationImage = { nodeId: string; assetId: string; title: string; preview: string; full: string }
export type VideoModel = { model: string; modes: { name: string; flags?: { flag: string; required: boolean; values?: string[]; min?: number; max?: number; step?: number; maxLength?: number }[]; references?: { min: number; max: number; types: { mediaType: string; min: number; max: number }[] } }[] }

export const defaultGenerationSettings: GenerationSettings = { model: '', ratio: '16:9', resolution: '720p', duration: 5 }
export function normalizeVideoGeneration(value: Partial<VideoGenerationData> | null | undefined): VideoGenerationData {
  return {
    kind: 'videoGeneration', title: typeof value?.title === 'string' ? value.title : '即梦视频',
    parts: Array.isArray(value?.parts) ? value.parts.flatMap((p): PromptPart[] => {
      if (p?.type === 'text' && typeof p.text === 'string') return [{ type: 'text', text: p.text }]
      if (p?.type === 'image' && [p.id, p.nodeId, p.assetId].every((s) => typeof s === 'string' && s)) return [{ type: 'image', id: p.id, nodeId: p.nodeId, assetId: p.assetId }]
      return []
    }) : [],
    settings: { model: typeof value?.settings?.model === 'string' ? value.settings.model : '', ratio: value?.settings?.ratio || '16:9', resolution: value?.settings?.resolution || '720p', duration: Number.isFinite(value?.settings?.duration) ? value!.settings!.duration : 5 },
    templates: Array.isArray(value?.templates) ? value.templates.filter((x) => typeof x?.nodeId === 'string' && typeof x.text === 'string').map((x) => ({ nodeId: x.nodeId, text: x.text })) : [],
    jobs: Array.isArray(value?.jobs) ? value.jobs.filter((j) => typeof j?.jobId === 'string' && ['preparing', 'quoted', 'submitted', 'running', 'succeeded', 'failed', 'unknown'].includes(j.state)).map((j) => ({ jobId: j.jobId, state: j.state, draftKey: typeof j.draftKey === 'string' ? j.draftKey : '', ...Object.fromEntries(['projectId', 'nodeId', 'submitId', 'webUrl', 'error', 'resourceId', 'resultNodeId'].filter((key) => typeof j[key as keyof GenerationJob] === 'string').map((key) => [key, j[key as keyof GenerationJob]])), ...(Number.isSafeInteger(j.maxCredits) ? { maxCredits: j.maxCredits } : {}), ...(j.inputSnapshot && Array.isArray(j.inputSnapshot.images) ? { inputSnapshot: { parts: normalizeVideoGeneration({ parts: j.inputSnapshot.parts }).parts, settings: normalizeVideoGeneration({ settings: j.inputSnapshot.settings }).settings, images: j.inputSnapshot.images.filter((i) => typeof i?.nodeId === 'string' && typeof i.assetId === 'string').map(({ nodeId, assetId, title }) => ({ nodeId, assetId, title: typeof title === 'string' ? title : '' })) } } : {}) })) : [],
  }
}

export function connectedGenerationNodes(nodes: Node[], edges: Edge[], targetId: string): Node[] {
  const sourceIds = new Set(edges.filter((e) => e.target === targetId).map((e) => e.source))
  return nodes.filter((n) => sourceIds.has(n.id) && ['editableText', 'imageNode'].includes(n.type ?? ''))
}

export function textNodePlainText(node: Node): string {
  const root = document.createElement('div')
  root.innerHTML = typeof node.data.contentHtml === 'string' ? node.data.contentHtml : ''
  root.querySelectorAll('script,style').forEach((x) => x.remove())
  root.querySelectorAll('br').forEach((x) => x.replaceWith('\n'))
  root.querySelectorAll('p,div,li,h1,h2,h3').forEach((x) => x.append('\n'))
  return (root.textContent ?? '').trim()
}

// Both identities matter: reconnecting a different node or changing its asset must be explicit.
export function missingPromptReferences(parts: PromptPart[], images: GenerationImage[]): PromptPart[] {
  return parts.filter((p) => p.type === 'image' && !images.some((i) => i.nodeId === p.nodeId && i.assetId === p.assetId))
}

export function generationDraftKey(parts: PromptPart[], settings: GenerationSettings, images: GenerationImage[]): string {
  return JSON.stringify({ parts, settings, images: images.map(({ nodeId, assetId }) => ({ nodeId, assetId })).sort((a, b) => a.nodeId.localeCompare(b.nodeId)) })
}

export function compileGenerationPrompt(parts: PromptPart[], remoteBySource: Record<string, string>): string {
  return parts.map((p) => {
    if (p.type === 'text') {
      if (/\{\{(?:node|res|uri|vid):/.test(p.text)) throw new Error('正文中的图片引用请通过 @ 标签插入。')
      return p.text
    }
    const id = remoteBySource[`${p.nodeId}:${p.assetId}`]
    if (!id) throw new Error('图片引用缺失，请重新连接或替换标签。')
    return `{{node:${id}}}`
  }).join('')
}
