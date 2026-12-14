import { describe, expect, it } from 'vitest'
import { resolveGroupingShortcut } from './groupingShortcut'

describe('resolveGroupingShortcut', () => {
  const plainKey = { key: 'g', metaKey: false, ctrlKey: false, shiftKey: false }

  it.each([
    ['Cmd', { metaKey: true }],
    ['Ctrl', { ctrlKey: true }],
  ])('groups with %s+G', (_name, modifier) => {
    expect(resolveGroupingShortcut({ ...plainKey, ...modifier })).toBe('group')
  })

  it.each([
    ['Cmd', { metaKey: true }],
    ['Ctrl', { ctrlKey: true }],
    ['legacy shortcut', {}],
  ])('ungroups with Shift+G and %s without falling through to grouping', (_name, modifier) => {
    expect(resolveGroupingShortcut({ ...plainKey, ...modifier, key: 'G', shiftKey: true })).toBe('ungroup')
  })

  it('leaves plain G and unrelated shortcuts alone', () => {
    expect(resolveGroupingShortcut(plainKey)).toBeNull()
    expect(resolveGroupingShortcut({ ...plainKey, key: 's', metaKey: true, shiftKey: true })).toBeNull()
  })
})
