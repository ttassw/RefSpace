import { describe, expect, it } from 'vitest'
import {
  buildCustomCanvasColorState,
  getCanvasColorOption,
  hsvToRgb,
  isDarkCanvasColor,
  normalizeCanvasColorValue,
  normalizeHexColor,
  rgbToHex,
} from './canvasColor'

describe('canvas color helpers', () => {
  it('normalizes preset, short hex, and invalid values', () => {
    expect(normalizeCanvasColorValue('sage')).toBe('sage')
    expect(normalizeCanvasColorValue('custom:#ABC')).toBe('custom:#aabbcc')
    expect(normalizeCanvasColorValue('unknown')).toBe('mist')
    expect(normalizeHexColor(' 123456 ')).toBe('#123456')
  })

  it('round-trips HSV colors through RGB hex output', () => {
    expect(rgbToHex(hsvToRgb(0, 100, 100))).toBe('#ff0000')
    expect(rgbToHex(hsvToRgb(120, 100, 100))).toBe('#00ff00')
    expect(rgbToHex(hsvToRgb(240, 100, 100))).toBe('#0000ff')
  })

  it('builds custom canvas presentation values', () => {
    expect(buildCustomCanvasColorState('#ffffff')).toEqual({
      hex: '#ffffff',
      hue: 0,
      saturation: 0,
      value: 100,
    })
    expect(getCanvasColorOption('custom:#ffffff')).toMatchObject({
      exportColor: '#ffffff',
      dotColor: 'rgba(32, 37, 44, 0.24)',
    })
    expect(getCanvasColorOption('custom:#000000')).toMatchObject({
      exportColor: '#000000',
      dotColor: 'rgba(255, 255, 255, 0.32)',
    })
  })

  it('selects edge contrast from the actual canvas color', () => {
    expect(isDarkCanvasColor('mist')).toBe(false)
    expect(isDarkCanvasColor('custom:#f4f4f4')).toBe(false)
    expect(isDarkCanvasColor('custom:#50555a')).toBe(true)
    expect(isDarkCanvasColor('custom:#16191d')).toBe(true)
  })
})
