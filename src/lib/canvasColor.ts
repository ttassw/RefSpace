export const canvasColorOptions = [
  {
    id: 'mist',
    label: '雾白',
    background:
      'radial-gradient(circle at top left, rgba(255, 255, 255, 0.88), transparent 36%), linear-gradient(180deg, rgba(249, 250, 251, 0.9), rgba(231, 233, 236, 0.95))',
    dotColor: '#b7bcc4',
    exportColor: '#d9dcdf',
  },
  {
    id: 'sand',
    label: '砂灰',
    background:
      'radial-gradient(circle at top left, rgba(255, 252, 247, 0.84), transparent 34%), linear-gradient(180deg, rgba(245, 240, 233, 0.92), rgba(227, 220, 210, 0.96))',
    dotColor: '#b8b0a6',
    exportColor: '#d9d1c7',
  },
  {
    id: 'sage',
    label: '鼠尾草',
    background:
      'radial-gradient(circle at top left, rgba(248, 251, 247, 0.84), transparent 34%), linear-gradient(180deg, rgba(234, 240, 234, 0.92), rgba(214, 223, 215, 0.96))',
    dotColor: '#aab5aa',
    exportColor: '#cfd8d0',
  },
  {
    id: 'frost',
    label: '霜蓝',
    background:
      'radial-gradient(circle at top left, rgba(248, 250, 252, 0.84), transparent 34%), linear-gradient(180deg, rgba(234, 239, 245, 0.92), rgba(214, 221, 230, 0.96))',
    dotColor: '#a8b3c1',
    exportColor: '#cfd7e0',
  },
  {
    id: 'blush',
    label: '雾粉',
    background:
      'radial-gradient(circle at top left, rgba(252, 247, 248, 0.84), transparent 34%), linear-gradient(180deg, rgba(245, 234, 237, 0.92), rgba(231, 215, 220, 0.96))',
    dotColor: '#bca8b0',
    exportColor: '#deccd1',
  },
  {
    id: 'dusk',
    label: '暮蓝',
    background:
      'radial-gradient(circle at top left, rgba(246, 248, 251, 0.84), transparent 34%), linear-gradient(180deg, rgba(227, 232, 239, 0.92), rgba(204, 212, 224, 0.96))',
    dotColor: '#9ba8bb',
    exportColor: '#c8d0dc',
  },
  {
    id: 'moss',
    label: '青苔',
    background:
      'radial-gradient(circle at top left, rgba(247, 250, 245, 0.84), transparent 34%), linear-gradient(180deg, rgba(229, 236, 226, 0.92), rgba(208, 219, 205, 0.96))',
    dotColor: '#9fae9f',
    exportColor: '#c8d3c7',
  },
  {
    id: 'pearl',
    label: '珠灰',
    background:
      'radial-gradient(circle at top left, rgba(251, 251, 250, 0.84), transparent 34%), linear-gradient(180deg, rgba(239, 239, 236, 0.92), rgba(223, 223, 218, 0.96))',
    dotColor: '#b1b1ab',
    exportColor: '#d8d8d2',
  },
] as const

export type CanvasColorId = (typeof canvasColorOptions)[number]['id']
export type CanvasColorValue = CanvasColorId | `custom:${string}`

export type CustomCanvasColorState = {
  hex: string
  hue: number
  saturation: number
  value: number
}

export function normalizeHexColor(value: string) {
  const trimmed = value.trim()
  const shortMatch = /^#?([0-9a-f]{3})$/i.exec(trimmed)

  if (shortMatch) {
    return `#${shortMatch[1].split('').map((character) => `${character}${character}`).join('')}`.toLowerCase()
  }

  const longMatch = /^#?([0-9a-f]{6})$/i.exec(trimmed)
  return longMatch ? `#${longMatch[1]}`.toLowerCase() : null
}

export function getCustomCanvasHex(value?: string) {
  if (!value) {
    return null
  }

  const rawValue = value.startsWith('custom:') ? value.slice('custom:'.length) : value
  return normalizeHexColor(rawValue)
}

export function normalizeCanvasColorValue(value?: string): CanvasColorValue {
  if (value && canvasColorOptions.some((option) => option.id === value)) {
    return value as CanvasColorId
  }

  const customHex = getCustomCanvasHex(value)
  return customHex ? `custom:${customHex}` : 'mist'
}

export function hexToRgb(hex: string) {
  const normalized = normalizeHexColor(hex) ?? '#8c8c8c'
  const value = Number.parseInt(normalized.slice(1), 16)

  return {
    r: (value >> 16) & 255,
    g: (value >> 8) & 255,
    b: value & 255,
  }
}

export function rgbToHex(rgb: { r: number; g: number; b: number }) {
  return `#${[rgb.r, rgb.g, rgb.b]
    .map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, '0'))
    .join('')}`
}

export function hsvToRgb(hue: number, saturation: number, value: number) {
  const normalizedHue = ((hue % 360) + 360) % 360
  const s = Math.max(0, Math.min(100, saturation)) / 100
  const v = Math.max(0, Math.min(100, value)) / 100
  const chroma = v * s
  const x = chroma * (1 - Math.abs(((normalizedHue / 60) % 2) - 1))
  const m = v - chroma
  const [r, g, b] =
    normalizedHue < 60 ? [chroma, x, 0] :
    normalizedHue < 120 ? [x, chroma, 0] :
    normalizedHue < 180 ? [0, chroma, x] :
    normalizedHue < 240 ? [0, x, chroma] :
    normalizedHue < 300 ? [x, 0, chroma] :
    [chroma, 0, x]

  return {
    r: (r + m) * 255,
    g: (g + m) * 255,
    b: (b + m) * 255,
  }
}

export function rgbToHsv(rgb: { r: number; g: number; b: number }) {
  const r = rgb.r / 255
  const g = rgb.g / 255
  const b = rgb.b / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  const hue =
    delta === 0 ? 0 :
    max === r ? 60 * (((g - b) / delta) % 6) :
    max === g ? 60 * ((b - r) / delta + 2) :
    60 * ((r - g) / delta + 4)

  return {
    hue: Math.round((hue + 360) % 360),
    saturation: max === 0 ? 0 : Math.round((delta / max) * 100),
    value: Math.round(max * 100),
  }
}

export function buildCustomCanvasColorState(hex: string): CustomCanvasColorState {
  const normalizedHex = normalizeHexColor(hex) ?? '#8c8c8c'
  const hsv = rgbToHsv(hexToRgb(normalizedHex))

  return {
    hex: normalizedHex,
    ...hsv,
  }
}

export function getCanvasColorOption(value: CanvasColorValue) {
  const matchedOption = canvasColorOptions.find((option) => option.id === value)

  if (matchedOption) {
    return matchedOption
  }

  const hex = getCustomCanvasHex(value) ?? '#8c8c8c'
  const { r, g, b } = hexToRgb(hex)
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255

  return {
    id: value,
    label: '自定义',
    background: hex,
    dotColor: luminance > 0.55 ? 'rgba(32, 37, 44, 0.24)' : 'rgba(255, 255, 255, 0.32)',
    exportColor: hex,
  }
}

export function isDarkCanvasColor(value: CanvasColorValue) {
  const { r, g, b } = hexToRgb(getCanvasColorOption(value).exportColor)
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return luminance <= 0.55
}
