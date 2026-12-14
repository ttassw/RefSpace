import { describe, expect, it } from 'vitest'
import {
  appendContentHistoryEntry, applyNodeDataHistory, createBoardTitleHistoryEntry,
  createNodeDataHistoryEntry, type ContentHistoryEntry,
} from './textEditHistory'
const boundary = (group = 1, recordedAt = 100) => ({ group, recordedAt, mergeKey: 'text-content' })
const title = (before: string, after: string, group = 1, time = 100) => createBoardTitleHistoryEntry(before, after, boundary(group, time))!

describe('text edit history', () => {
  it('ignores semantically unchanged stored fields', () => {
    expect(createNodeDataHistoryEntry('a', { blocks: [{ id: 'b', html: 'a' }] }, { blocks: [{ id: 'b', html: 'a' }] }, boundary())).toBeNull()
    expect(createBoardTitleHistoryEntry('a', 'a', boundary())).toBeNull()
  })
  it('clones only changed fields and keeps a detached before/after value', () => {
    const before = { document: { blocks: ['old'] }, hugeMedia: 'data:unused', callback: () => {} }
    const after = { document: { blocks: ['new'] } }
    const entry = createNodeDataHistoryEntry('a', before, after, boundary())!
    before.document.blocks.push('mutated'); after.document.blocks.push('mutated')
    expect(entry.before).toEqual({ document: { blocks: ['old'] } })
    expect(entry.after).toEqual({ document: { blocks: ['new'] } })
  })
  it('merges adjacent input and drops a group that returns to its initial value', () => {
    let history: ContentHistoryEntry[] = []
    history = appendContentHistoryEntry(history, title('old', 'a'), 50)
    history = appendContentHistoryEntry(history, title('a', 'ab', 1, 200), 50)
    expect(history).toHaveLength(1)
    expect(history[0]).toMatchObject({ before: 'old', after: 'ab' })
    expect(appendContentHistoryEntry(history, title('ab', 'old', 1, 300), 50)).toEqual([])
  })
  it('separates pauses, focus groups, changed targets and fields, and structural operations', () => {
    for (const next of [title('a', 'b', 1, 1200), title('a', 'b', 2, 200), title('external', 'b', 1, 200)]) {
      expect(appendContentHistoryEntry([title('old', 'a')], next, 50)).toHaveLength(2)
    }
    const node = (id: string, key: string) => createNodeDataHistoryEntry(id, { [key]: 'a' }, { [key]: 'b' }, boundary())!
    expect(appendContentHistoryEntry([node('a', 'title')], node('b', 'title'), 50)).toHaveLength(2)
    expect(appendContentHistoryEntry([node('a', 'title')], node('a', 'contentHtml'), 50)).toHaveLength(2)
    expect(appendContentHistoryEntry([{ kind: 'snapshot' }], title('a', 'b'), 50)).toHaveLength(2)
    expect(appendContentHistoryEntry([{ kind: 'node-positions' }], title('a', 'b'), 50)).toHaveLength(2)
  })
  it('caps history at 50 independently undoable steps', () => {
    let history: ContentHistoryEntry[] = []
    for (let n = 0; n < 75; n++) history = appendContentHistoryEntry(history, title(String(n), String(n + 1), n), 50)
    expect(history).toHaveLength(50)
    expect(history[0]).toMatchObject({ before: '25' })
    expect(appendContentHistoryEntry([title('a', 'b')], title('b', 'c', 2), 1)).toHaveLength(1)
  })
  it('restores correlated text fields without touching geometry, other data or other nodes', () => {
    const blocks = [{ id: 'b', contentHtml: 'old' }]
    const first = { id: 'a', position: { x: 22, y: 33 }, data: { contentHtml: 'new', promptBlocks: [{ id: 'b', contentHtml: 'new' }], title: 'keep', callback: () => {} } }
    const second = { id: 'b', position: { x: 44, y: 55 }, data: { title: 'other' } }
    const entry = createNodeDataHistoryEntry('a', { contentHtml: 'old', promptBlocks: blocks }, { contentHtml: 'new', promptBlocks: first.data.promptBlocks }, boundary())!
    const undone = applyNodeDataHistory([first, second], entry, 'before')
    expect(undone[0].data).toMatchObject({ contentHtml: 'old', promptBlocks: blocks, title: 'keep' })
    expect((undone[0].data as { callback?: () => void }).callback).toBe(first.data.callback)
    expect(undone[0].position).toBe(first.position)
    expect(undone[1]).toBe(second)
    expect((applyNodeDataHistory(undone, entry, 'after')[0].data as { contentHtml?: string }).contentHtml).toBe('new')
  })
  it('removes a field on undo when it did not previously exist and tolerates missing nodes', () => {
    const entry = createNodeDataHistoryEntry('a', {}, { document: { blocks: [] } }, boundary())!
    expect(applyNodeDataHistory([{ id: 'a', data: { title: 'keep', document: { blocks: [] } } }], entry, 'before')[0].data).toEqual({ title: 'keep' })
    const nodes = [{ id: 'other', data: {} }]
    expect(applyNodeDataHistory(nodes, entry, 'before')[0]).toBe(nodes[0])
  })
  it('keeps one IME composition together even when the candidate selection takes longer than the pause limit', () => {
    const first = { ...title('', 'n'), composing: true }
    const second = { ...title('n', '你', 1, 4000), composing: true }
    expect(appendContentHistoryEntry([first], second, 50)).toHaveLength(1)
    expect(appendContentHistoryEntry([first], title('n', 'normal', 1, 4000), 50)).toHaveLength(2)
  })
})
