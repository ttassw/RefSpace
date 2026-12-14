// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  defaultImageAnnotationBorderColor,
  defaultImageAnnotationMarkColor,
  formatImageAnnotationNotes,
  getImageAnnotationGeometry,
  getImageAnnotationNoteGeometry,
  maxImageAnnotationTextLength,
  normalizeImageAnnotations,
} from './imageAnnotations'

describe('image annotation storage and geometry', () => {
  it('keeps editable marks across a JSON round trip and rejects invalid annotation fields', () => {
    const annotation = normalizeImageAnnotations({
      borderColor: '#5CA8FF',
      marks: [
        { id: 'rect', color: 'url(bad)', type: 'rectangle', x: 0.75, y: -0.5, width: 0.5, height: 0.5 },
        { id: 'arrow', color: '#ffffff', type: 'arrow', startX: 0, startY: 0.5, endX: 1, endY: 0.5 },
        { id: 'arrow', color: '#ffffff', type: 'arrow', startX: 0, startY: 0.5, endX: 0, endY: 0 },
        { id: 'empty', type: 'arrow', startX: 0, startY: 0, endX: 0, endY: 0 },
        { id: 'bad-data', type: 'text', x: NaN, y: 0, text: '注释' },
        { id: 'note', type: 'text', x: 0.25, y: 0.75, text: ' 标题\r\n字 😀 ' },
      ],
    })
    expect(annotation).toEqual({
      borderColor: '#5ca8ff',
      marks: [
        { id: 'rect', color: defaultImageAnnotationMarkColor, type: 'rectangle', x: 0.75, y: 0, width: 0.25, height: 0.5 },
        { id: 'arrow', color: '#ffffff', type: 'arrow', startX: 0, startY: 0.5, endX: 1, endY: 0.5 },
        { id: 'note', color: defaultImageAnnotationMarkColor, type: 'text', x: 0.25, y: 0.75, text: '标题\n字 😀' },
      ],
    })
    expect(normalizeImageAnnotations(JSON.parse(JSON.stringify(annotation)))).toEqual(annotation)
    expect(normalizeImageAnnotations({ marks: [], borderColor: defaultImageAnnotationBorderColor })).toBeUndefined()
    expect(normalizeImageAnnotations({ marks: [], borderColor: '#5ca8ff' })).toEqual({ marks: [], borderColor: '#5ca8ff' })
  })

  it('uses full-image coordinates and a finite arrow head when the image is not square', () => {
    const arrow = getImageAnnotationGeometry({
      id: 'arrow', color: '#ffffff', type: 'arrow', startX: 0.1, startY: 0.2, endX: 0.9, endY: 0.2,
    }, 1600, 600)
    if (arrow.type !== 'arrow') throw new Error('unexpected geometry')
    expect(arrow).toMatchObject({ startX: 160, startY: 120, endX: 1440, endY: 120 })
    expect(arrow.head[0]).toEqual({ x: 1440, y: 120 })
    expect(arrow.head[1].x).toBeLessThan(1440)
    expect(arrow.head[1].y).toBeLessThan(120)
    expect(arrow.head[2].y).toBeGreaterThan(120)
  })

  it('restores linked point and region notes and numbers a multiline clipboard list in that order', () => {
    const annotation = normalizeImageAnnotations({
      notes: [
        { id: ' region ', x: 0.75, y: 0.125, width: 0.5, height: 0.125, text: ' 往上移动。\r\n对齐上边。 ' },
        { id: 'region', x: 0.75, y: 0, width: 0, height: 0, text: '重复条目' },
        { id: 'blank', x: 0, y: 0, width: 0, height: 0, text: ' ' },
        { id: 'invalid', x: 0.5, y: 0.5, width: -0.25, height: 0, text: '无效坐标' },
        { id: 'point', x: 1, y: 1, width: 0, height: 0, text: '删除这里。' },
      ],
    })
    expect(annotation).toEqual({
      borderColor: defaultImageAnnotationBorderColor,
      marks: [],
      notes: [
        { id: 'region', x: 0.75, y: 0.125, width: 0.25, height: 0.125, text: '往上移动。\n对齐上边。' },
        { id: 'point', x: 1, y: 1, width: 0, height: 0, text: '删除这里。' },
      ],
    })
    if (!annotation?.notes) throw new Error('missing notes')
    expect(normalizeImageAnnotations(JSON.parse(JSON.stringify(annotation)))).toEqual(annotation)
    expect(formatImageAnnotationNotes(annotation.notes)).toBe('1. 往上移动。\n   对齐上边。\n2. 删除这里。')
    const [region, point] = annotation.notes.map(note => getImageAnnotationNoteGeometry(note, 1600, 800))
    expect(region.region).toEqual({ x: 1200, y: 100, width: 400, height: 100 })
    expect(point.region).toBeNull()
    expect(point.cx + point.radius).toBeLessThan(1600)
    expect(point.cy + point.radius).toBeLessThan(800)
  })

  it('wraps and repositions long multiline text near the bottom right of the image', () => {
    const note = '改改\n' + '😀'.repeat(maxImageAnnotationTextLength)
    const annotation = normalizeImageAnnotations({
      marks: [{ id: 'note', type: 'text', x: 0.99, y: 0.99, text: note }],
    })
    const mark = annotation?.marks[0]
    if (mark?.type !== 'text') throw new Error('missing text mark')
    expect(Array.from(mark.text)).toHaveLength(maxImageAnnotationTextLength)
    expect(mark.text.endsWith('😀')).toBe(true)
    const text = getImageAnnotationGeometry(mark, 400, 200)
    if (text.type !== 'text') throw new Error('unexpected geometry')
    expect(text.lines[0].text).toBe('改改')
    expect(text.lines.length).toBeGreaterThan(2)
    expect(text.lines.every(line => line.x > 0 && line.x < 300 && line.y > 0 && line.y < 200)).toBe(true)
  })
})
