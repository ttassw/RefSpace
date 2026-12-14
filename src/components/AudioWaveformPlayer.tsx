import { useEffect, useRef, useState } from 'react'
import type WaveSurfer from 'wavesurfer.js'
import { getAudioAssets } from '../lib/audioAssetStorage'
import { formatAudioTime, loadAudioWaveform, parseAudioTime } from '../lib/audioWaveform'
import './audio-production.css'

let playingAudio: HTMLAudioElement | null = null

export function AudioWaveformPlayer({ assetId, audioSrc, duration: initialDuration = 0 }: { assetId?: string; audioSrc?: string; duration?: number }) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const waveformRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<WaveSurfer | null>(null)
  const editingPositionRef = useRef(false)
  const [src, setSrc] = useState(audioSrc ?? '')
  const [duration, setDuration] = useState(initialDuration)
  const [currentTime, setCurrentTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [active, setActive] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [position, setPosition] = useState('00:00')
  const [message, setMessage] = useState('点击播放或加载波形')
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let alive = true
    setSrc(audioSrc ?? ''); setActive(false); setReady(false); setDuration(initialDuration); setCurrentTime(0); setZoom(1); setPlaying(false)
    setMessage('点击播放或加载波形'); setPosition('00:00'); editingPositionRef.current = false
    if (!audioSrc && assetId) void getAudioAssets([assetId]).then(assets => {
      if (alive) { setSrc(assets[0]?.dataUrl ?? ''); if (!assets.length) setMessage('音频资源缺失，请重新打开项目目录。') }
    }).catch(error => { if (alive) setMessage(error instanceof Error ? error.message : '音频读取失败') })
    return () => { alive = false }
  }, [assetId, audioSrc, initialDuration])

  useEffect(() => {
    const element = audioRef.current
    if (!element) return
    return () => { element.pause(); if (playingAudio === element) playingAudio = null }
  }, [src])

  useEffect(() => {
    if (!active || !src || !duration || !audioRef.current || !waveformRef.current) return
    const abort = new AbortController()
    let instance: WaveSurfer | null = null
    setMessage('正在读取波形…')
    void (async () => {
      const peaks = await loadAudioWaveform(assetId ?? src, src, duration, abort.signal)
      if (abort.signal.aborted) return
      const { default: WaveSurfer } = await import('wavesurfer.js')
      if (abort.signal.aborted) return
      instance = WaveSurfer.create({ container: waveformRef.current!, media: audioRef.current!, peaks: [peaks.peaks], duration: peaks.duration,
        height: 64, waveColor: '#8796a9', progressColor: '#75bca7', cursorColor: '#edbc78', barWidth: 2, barGap: 1, barRadius: 2,
        fillParent: true, autoScroll: true, autoCenter: false, dragToSeek: true, interact: true })
      engineRef.current = instance
      setReady(true); setMessage('')
    })().catch(error => { if (!abort.signal.aborted) setMessage(error instanceof Error ? error.message : '波形读取失败，仍可尝试播放。') })
    return () => { abort.abort(); instance?.destroy(); if (engineRef.current === instance) engineRef.current = null }
  }, [active, assetId, src, duration])

  useEffect(() => {
    const width = waveformRef.current?.clientWidth ?? 340
    if (ready && duration) engineRef.current?.zoom(Math.max(.001, width * zoom / duration))
  }, [zoom, duration, ready])

  const seek = (time: number) => {
    if (!audioRef.current || !duration) return
    const next = Math.max(0, Math.min(duration, time))
    audioRef.current.currentTime = next; setCurrentTime(next); setPosition(formatAudioTime(next))
  }
  return <div className="audio-waveform nodrag nopan nowheel" onPointerDown={event => event.stopPropagation()} onWheel={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
    <audio ref={audioRef} src={src || undefined} preload={active ? 'metadata' : 'none'}
      onLoadedMetadata={event => { const value = event.currentTarget.duration; if (Number.isFinite(value)) setDuration(value) }}
      onTimeUpdate={event => { setCurrentTime(event.currentTarget.currentTime); if (!editingPositionRef.current) setPosition(formatAudioTime(event.currentTarget.currentTime)) }}
      onPlay={event => { if (playingAudio && playingAudio !== event.currentTarget) playingAudio.pause(); playingAudio = event.currentTarget; setPlaying(true) }}
      onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} onError={() => setMessage('音频无法播放，文件可能损坏或格式不受支持。')} />
    <div className="audio-waveform__position"><label>播放位置 <input aria-label="播放位置" value={position} onFocus={() => { editingPositionRef.current = true }} onChange={event => setPosition(event.target.value)} onBlur={() => { editingPositionRef.current = false; const value = parseAudioTime(position); if (value !== null) seek(value); else setPosition(formatAudioTime(currentTime)) }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} /></label><span>{formatAudioTime(duration)}</span></div>
    <input className="audio-waveform__seek" aria-label="定位播放时间" type="range" min="0" max={duration || 1} step="0.01" value={Math.min(currentTime, duration || 1)} disabled={!duration} onChange={event => seek(Number(event.target.value))} />
    <div className="audio-waveform__viewport" ref={waveformRef} />
    {message && <button className="audio-waveform__message" disabled={!src} onClick={() => { setActive(true); audioRef.current?.load() }} type="button">{message}</button>}
    <div className="audio-waveform__controls"><button aria-label={playing ? '暂停音频' : '播放音频'} disabled={!src} type="button" onClick={() => {
      setActive(true)
      const audio = audioRef.current
      if (!audio) return
      if (playing) audio.pause(); else void audio.play().catch(() => setMessage('播放失败，请检查文件或再次点击播放。'))
    }}>{playing ? 'Ⅱ' : '▶'}</button><span>{formatAudioTime(currentTime)} / {formatAudioTime(duration)}</span><button aria-label="缩小波形" disabled={!ready || zoom === 1} onClick={() => setZoom(value => Math.max(1, value / 2))} type="button">−</button><button disabled={!ready} onClick={() => setZoom(1)} type="button">全览</button><button aria-label="放大波形" disabled={!ready || zoom >= 64} onClick={() => setZoom(value => Math.min(64, value * 2))} type="button">＋</button></div>
  </div>
}
