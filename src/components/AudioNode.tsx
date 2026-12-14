import { memo, useEffect, useRef, useState } from 'react'
import { Handle, Position, type NodeProps } from 'reactflow'
import './media-node-handles.css'
import { AudioWaveformPlayer } from './AudioWaveformPlayer'
import type { StoredAudioNodeData } from '../lib/flowStorage'
import { audioProductionLabels } from '../lib/audioProductionTypes'

export type AudioNodeData = StoredAudioNodeData & {
  onTitleChange: (nextValue: string) => void
  onEditStart?: () => void
  onEditEnd?: () => void
  readOnly?: boolean
}

function getOriginLabel(origin?: AudioNodeData['voiceOrigin']) {
  switch (origin) {
    case 'design':
      return '声音设计'
    case 'clone':
      return '声音克隆'
    case 'synthesize':
      return '语音合成'
    default:
      return '音频'
  }
}

function formatDuration(duration?: number) {
  if (!duration || !Number.isFinite(duration) || duration <= 0) {
    return ''
  }

  const minutes = Math.floor(duration / 60)
  const seconds = Math.floor(duration % 60)
  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`
}

function AudioNodeComponent({ data }: NodeProps<AudioNodeData>) {
  const inputRef = useRef<HTMLInputElement>(null)
  const isComposingRef = useRef(false)
  const [editingTitle, setEditingTitle] = useState(false)
  const [draftTitle, setDraftTitle] = useState(data.title)

  useEffect(() => {
    setDraftTitle(data.title)
  }, [data.title])

  useEffect(() => {
    if (!editingTitle) {
      return
    }

    window.requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
  }, [editingTitle])

  const originLabel = data.productionKind ? audioProductionLabels[data.productionKind] : getOriginLabel(data.voiceOrigin)
  const durationLabel = formatDuration(data.duration)

  return (
    <div className="audio-node">
      <Handle className="audio-node__handle" position={Position.Left} type="target" id="left-target" />
      <Handle className="audio-node__handle" position={Position.Right} type="source" id="right-source" />
      <div className="audio-node__header">
        <span className="audio-node__badge">{originLabel}</span>
        {durationLabel ? <span className="audio-node__meta">{durationLabel}</span> : null}
      </div>
      {editingTitle ? (
        <input
          className="audio-node__title-input"
          onBlur={() => {
            const nextTitle = draftTitle.trim() || '音频节点'
            setEditingTitle(false)
            setDraftTitle(nextTitle)
            data.onTitleChange(nextTitle)
            data.onEditEnd?.()
          }}
          onChange={(event) => setDraftTitle(event.target.value)}
          onCompositionEnd={() => {
            isComposingRef.current = false
          }}
          onCompositionStart={() => {
            isComposingRef.current = true
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !isComposingRef.current) {
              event.preventDefault()
              const nextTitle = draftTitle.trim() || '音频节点'
              setEditingTitle(false)
              setDraftTitle(nextTitle)
              data.onTitleChange(nextTitle)
              data.onEditEnd?.()
            }

            if (event.key === 'Escape') {
              event.preventDefault()
              setEditingTitle(false)
              setDraftTitle(data.title)
              data.onEditEnd?.()
            }
          }}
          ref={inputRef}
          value={draftTitle}
        />
      ) : (
        <button
          className="audio-node__title"
          disabled={data.readOnly}
          onClick={() => {
            if (data.readOnly) {
              return
            }

            setEditingTitle(true)
            data.onEditStart?.()
          }}
          type="button"
        >
          {data.title.trim() || '音频节点'}
        </button>
      )}
      <AudioWaveformPlayer assetId={data.assetId} audioSrc={data.audioSrc} duration={data.duration} />
      {data.description || data.transcript || data.voiceId ? <div className="audio-node__summary" title={[data.description, data.transcript, data.voiceId].filter(Boolean).join('\n')}>
        {data.description || data.transcript || '包含可复用音色'}
      </div> : null}
    </div>
  )
}

export const AudioNode = memo(AudioNodeComponent)
