import type { NodeTone } from '../components/EditableTextNode'

export const shellFontScaleStorageKey = 'flow-whiteboard.shell-font-scale'
export const shellSizeScaleStorageKey = 'flow-whiteboard.shell-size-scale'
export const defaultShellFontScale = 80
export const defaultShellSizeScale = 65
export const shellFontScaleMin = 60
export const shellFontScaleMax = 120
export const shellSizeScaleMin = 45
export const shellSizeScaleMax = 100
export const shellScaleStep = 5

export const toneOptions: Array<{ tone: NodeTone; label: string; preview: string }> = [
  { tone: 'mist', label: '雾灰', preview: 'linear-gradient(180deg, rgba(255, 255, 255, 0.97), rgba(243, 244, 246, 0.95))' },
  { tone: 'stone', label: '岩灰', preview: 'linear-gradient(180deg, rgba(247, 246, 243, 0.97), rgba(232, 228, 222, 0.95))' },
  { tone: 'slate', label: '深灰', preview: 'linear-gradient(180deg, rgba(231, 235, 239, 0.97), rgba(213, 219, 225, 0.95))' },
  { tone: 'smoke', label: '银灰', preview: 'linear-gradient(180deg, rgba(244, 246, 248, 0.97), rgba(223, 227, 231, 0.95))' },
  { tone: 'sage', label: '鼠尾草', preview: 'linear-gradient(180deg, rgba(238, 243, 236, 0.97), rgba(218, 228, 217, 0.95))' },
  { tone: 'frost', label: '霜蓝', preview: 'linear-gradient(180deg, rgba(238, 243, 249, 0.97), rgba(216, 225, 236, 0.95))' },
  { tone: 'blush', label: '雾粉', preview: 'linear-gradient(180deg, rgba(248, 241, 242, 0.97), rgba(234, 221, 224, 0.95))' },
  { tone: 'dusk', label: '暮蓝', preview: 'linear-gradient(180deg, rgba(235, 238, 244, 0.97), rgba(214, 219, 230, 0.95))' },
]
