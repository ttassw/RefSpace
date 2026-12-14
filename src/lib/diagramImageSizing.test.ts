// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { diagramImagePresetWidth, snapDiagramImageWidth } from './diagramImageSizing'

describe('document image row widths', () => {
  it.each([360, 640, 1200])('fits half + quarter + quarter and two gaps into %spx', width => {
    const half = diagramImagePresetWidth('half', width)
    const quarter = diagramImagePresetWidth('quarter', width)
    expect(half + quarter * 2 + 12 * 2).toBeCloseTo(width, 10)
  })

  it.each([['full', 1], ['half', 2], ['third', 3], ['quarter', 4]] as const)(
    'fits a uniform %s row including its gutters', (preset, count) => {
      const width = diagramImagePresetWidth(preset, 1000)
      expect(width * count + 12 * (count - 1)).toBeCloseTo(1000, 10)
    },
  )

  it('supports a custom or zero gap without changing the row width', () => {
    expect(diagramImagePresetWidth('third', 900, 15)).toBe(290)
    expect(diagramImagePresetWidth('quarter', 900, 0)).toBe(225)
  })

  it('never returns less than a pixel when the container is narrower than its gutters', () => {
    expect(diagramImagePresetWidth('quarter', 20)).toBe(1)
    expect(diagramImagePresetWidth('full', 0.5)).toBe(1)
  })

  it.each([Number.NaN, Infinity, -Infinity, 0, -20])('uses a finite fallback container for %s', width => {
    for (const preset of ['full', 'half', 'third', 'quarter'] as const) {
      expect(diagramImagePresetWidth(preset, width)).toBe(1)
      expect(snapDiagramImageWidth(500, width)).toEqual({ preset: 'full', width: 1, snapped: true })
    }
  })
})

describe('document image width snapping', () => {
  const container = 1000
  const half = diagramImagePresetWidth('half', container)
  const quarter = diagramImagePresetWidth('quarter', container)

  it.each([-12, 0, 12])('snaps to the exact half width at an offset of %spx', delta => {
    expect(snapDiagramImageWidth(half + delta, container)).toEqual({ preset: 'half', width: half, snapped: true })
  })

  it.each([-13, 13])('preserves continuous drag width outside the snap threshold (%spx)', delta => {
    expect(snapDiagramImageWidth(half + delta, container)).toEqual({ preset: 'half', width: half + delta, snapped: false })
  })

  it('keeps the nearest release preset during a continuous preview between columns', () => {
    const third = diagramImagePresetWidth('third', container)
    expect(snapDiagramImageWidth(third + 30, container)).toEqual({ preset: 'third', width: third + 30, snapped: false })
    expect(snapDiagramImageWidth(700, container)).toEqual({ preset: 'half', width: 700, snapped: false })
  })

  it('clamps out-of-range requests to the available extreme presets', () => {
    expect(snapDiagramImageWidth(-100, container)).toEqual({ preset: 'quarter', width: quarter, snapped: true })
    expect(snapDiagramImageWidth(0, container)).toEqual({ preset: 'quarter', width: quarter, snapped: true })
    expect(snapDiagramImageWidth(2000, container)).toEqual({ preset: 'full', width: container, snapped: true })
  })

  it('honors a custom snap distance and permits exact-only snapping', () => {
    expect(snapDiagramImageWidth(half + 6, container, 12, 5).snapped).toBe(false)
    expect(snapDiagramImageWidth(half + 6, container, 12, 6).snapped).toBe(true)
    expect(snapDiagramImageWidth(half + 0.1, container, 12, 0).snapped).toBe(false)
    expect(snapDiagramImageWidth(half, container, 12, 0).snapped).toBe(true)
  })

  it.each([Number.NaN, Infinity, -Infinity])('returns a finite full-width fallback for desired %s', width => {
    expect(snapDiagramImageWidth(width, container)).toEqual({ preset: 'full', width: container, snapped: true })
  })

  it.each([Number.NaN, Infinity, -Infinity, -12])('normalizes an invalid gap or snap threshold (%s)', invalid => {
    expect(diagramImagePresetWidth('half', container, invalid)).toBe(half)
    expect(snapDiagramImageWidth(half + 12, container, invalid, invalid)).toEqual({ preset: 'half', width: half, snapped: true })
  })

  it('keeps results finite for extremely large input values', () => {
    for (const desired of [1, Number.MAX_VALUE]) {
      const result = snapDiagramImageWidth(desired, Number.MAX_VALUE, Number.MAX_VALUE, Number.MAX_VALUE)
      expect(Number.isFinite(result.width)).toBe(true)
      expect(result.width).toBeGreaterThanOrEqual(1)
    }
  })
})
