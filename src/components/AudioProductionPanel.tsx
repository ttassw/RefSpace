import { useEffect, useRef } from 'react'
import { audioFileAccept } from '../lib/audioAssetStorage'
import { getAudioGenerationProvider } from '../lib/audioGenerationProvider'
import { audioProductionKinds, audioProductionLabels, type AudioProductionData, type AudioProductionDraft } from '../lib/audioProductionTypes'
import { AudioWaveformPlayer } from './AudioWaveformPlayer'
import './audio-production.css'

type Props = {
  data: AudioProductionData; busy: boolean; error?: string; readOnly: boolean
  onClose: () => void; onChange: (patch: Partial<AudioProductionData>) => void; onEditStart: () => void
  onImport: (file: File) => void; onGenerate: () => void; onResume: () => void; onPublish: (id: string) => void
}
export function AudioProductionPanel({ data, busy, error, readOnly, onClose, onChange, onEditStart, onImport, onGenerate, onResume, onPublish }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const dialog = dialogRef.current
    dialog?.showModal()
    return () => { dialog?.close(); previous?.focus() }
  }, [])
  const provider = getAudioGenerationProvider()
  const configured = !!provider?.capabilities.kinds.includes(data.kind)
  const draft = data.drafts[data.kind]
  const disabled = busy || readOnly
  const patchDraft = (patch: Partial<AudioProductionDraft>) => onChange({ drafts: { ...data.drafts, [data.kind]: { ...draft, ...patch } } })
  const candidates = data.candidates.filter(candidate => candidate.kind === data.kind)
  return <dialog className="audio-production-dialog" ref={dialogRef} onCancel={event => { event.preventDefault(); onCloseRef.current() }} aria-label="音频制作窗口">
    <div className="audio-production-panel" onKeyDown={event => event.stopPropagation()}>
      <header><input aria-label="制作节点名称" value={data.title} disabled={disabled} onFocus={onEditStart} onChange={event => onChange({ title: event.target.value })} /><button type="button" aria-label="关闭音频制作窗口" onClick={onClose}>关闭</button></header>
      <nav role="tablist" aria-label="音频制作类型">{audioProductionKinds.map(kind => <button type="button" role="tab" key={kind} aria-selected={kind === data.kind} disabled={busy} onClick={() => { onEditStart(); onChange({ kind }) }}>{audioProductionLabels[kind]}</button>)}</nav>
      <div className="audio-production-panel__body">
        <div className="audio-production-panel__form">
          <label>制作描述<textarea disabled={disabled} value={draft.prompt} placeholder={data.kind === 'sound-effects' ? '例如：雨滴落在铁皮屋顶上，远处有低沉雷声' : data.kind === 'music' ? '例如：温暖、克制的钢琴与弦乐，适合人物告别场景' : '例如：成熟沉稳的中文女声，略带沙哑，语气自然'} onFocus={onEditStart} onChange={event => patchDraft({ prompt: event.target.value })} /></label>
          {data.kind !== 'voice-design' && <label>目标时长（秒）<input type="number" min="1" max="3600" disabled={disabled} value={draft.duration} onFocus={onEditStart} onChange={event => patchDraft({ duration: Number(event.target.value) })} /></label>}
          {data.kind === 'sound-effects' && <label><input type="checkbox" disabled={disabled || !provider?.capabilities.loop} checked={draft.loop} onChange={event => { onEditStart(); patchDraft({ loop: event.target.checked }) }} />循环音效{!provider?.capabilities.loop ? '（接入支持循环的服务后可用）' : ''}</label>}
          {data.kind === 'music' && <>
            <label>风格与情绪<input disabled={disabled} value={draft.style} onFocus={onEditStart} onChange={event => patchDraft({ style: event.target.value })} /></label>
            <label>乐器<input disabled={disabled} value={draft.instruments} onFocus={onEditStart} onChange={event => patchDraft({ instruments: event.target.value })} /></label>
            <label><input type="checkbox" disabled={disabled || !provider?.capabilities.lyrics} checked={draft.instrumental} onChange={event => { onEditStart(); patchDraft({ instrumental: event.target.checked }) }} />纯音乐{!provider?.capabilities.lyrics ? '（人声支持取决于服务）' : ''}</label>
          </>}
          {data.kind === 'voice-design' && <>
            <label>语言与口音<input disabled={disabled} value={draft.accent} onFocus={onEditStart} onChange={event => patchDraft({ accent: event.target.value })} /></label>
            <label>表达情绪<input disabled={disabled} value={draft.emotion} onFocus={onEditStart} onChange={event => patchDraft({ emotion: event.target.value })} /></label>
            <label>试听文本<textarea disabled={disabled} value={draft.previewText} onFocus={onEditStart} onChange={event => patchDraft({ previewText: event.target.value })} /></label>
            <p className="audio-production-panel__hint">音色设计先输出试听音频；服务支持时保留音色标识，以便后续继续制作配音。</p>
          </>}
          <p className="audio-production-panel__hint">{configured ? `音频服务：${provider!.label}` : '尚未配置音频服务。可以先设计参数，或导入已有音频试听与输出。'}</p>
        </div>
        <div className="audio-production-panel__results"><strong>候选音频 · {candidates.length}</strong>
          <label>导入已有音频<input aria-label="导入已有音频" type="file" accept={audioFileAccept} disabled={disabled} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) { onEditStart(); onImport(file) } }} /></label>
          {!candidates.length && <p className="audio-production-panel__hint">试听后再输出到白板；再次制作会保留已有结果。</p>}
          {candidates.map(candidate => <article className="audio-production-panel__candidate" key={candidate.id}><h4>{candidate.fileName}</h4><AudioWaveformPlayer assetId={candidate.assetId} duration={candidate.duration} /><button type="button" disabled={disabled || !!candidate.publishedNodeId} onClick={() => onPublish(candidate.id)}>{candidate.publishedNodeId ? '已输出到白板' : '输出到白板'}</button></article>)}
        </div>
      </div>
      <footer><div><p className="audio-production-panel__hint">{busy ? '正在处理音频…' : '草稿随项目保存。关闭窗口不会清空参数。'}</p>{error && <p role="alert" className="audio-production-panel__error">{error}</p>}</div><div>
        {data.job && data.job.status !== 'succeeded' && <button type="button" disabled={disabled || provider?.id !== data.job.providerId || !provider?.capabilities.kinds.includes(data.job.kind)} onClick={onResume}>查询原任务</button>}
        <button type="button" disabled={disabled || !configured || data.job?.status === 'queued' || data.job?.status === 'running' || !draft.prompt.trim() || (data.kind === 'voice-design' && !draft.previewText.trim())} onClick={() => { onEditStart(); onGenerate() }}>生成候选音频</button>
      </div></footer>
    </div>
  </dialog>
}
