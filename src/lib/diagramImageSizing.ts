import type { DiagramImageWidthPreset } from './diagramDocument'

const columns: Record<DiagramImageWidthPreset, 1 | 2 | 3 | 4> = {
  full: 1, half: 2, third: 3, quarter: 4,
}
const presets = ['full', 'half', 'third', 'quarter'] as const
const defaultGap = 12

function safeContainerWidth(value: number) {
  return Number.isFinite(value) && value > 0 ? value : 1
}

function safeNonnegative(value: number) {
  return Number.isFinite(value) && value >= 0 ? value : defaultGap
}

/** Width includes its share of the row's gutters, including mixed-size rows. */
export function diagramImagePresetWidth(
  preset: DiagramImageWidthPreset,
  containerWidth: number,
  gap = defaultGap,
): number {
  const count = Object.hasOwn(columns, preset) ? columns[preset] : 1
  return Math.max(1, (safeContainerWidth(containerWidth) - (count - 1) * safeNonnegative(gap)) / count)
}

/** Continuous drag preview near a finite set of widths; release uses preset. */
export function snapDiagramImageWidth(
  desiredWidth: number,
  containerWidth: number,
  gap = defaultGap,
  snapPixels = 12,
): { preset: DiagramImageWidthPreset; width: number; snapped: boolean } {
  const full = diagramImagePresetWidth('full', containerWidth, gap)
  const quarter = diagramImagePresetWidth('quarter', containerWidth, gap)
  const desired = Number.isFinite(desiredWidth) ? desiredWidth : full
  const clamped = Math.min(full, Math.max(quarter, desired))
  let nearest: DiagramImageWidthPreset = 'full'
  let nearestWidth = full
  let nearestDistance = Math.abs(clamped - full)
  for (const preset of presets.slice(1)) {
    const width = diagramImagePresetWidth(preset, containerWidth, gap)
    const distance = Math.abs(clamped - width)
    if (distance < nearestDistance) {
      nearest = preset
      nearestWidth = width
      nearestDistance = distance
    }
  }
  const snapped = nearestDistance <= safeNonnegative(snapPixels)
  return { preset: nearest, width: snapped ? nearestWidth : clamped, snapped }
}
