import { act } from 'react'
import { afterEach, expect, it } from 'vitest'
import { mountHook } from '../test/mountHook'
import { useBoardHistory, type BoardHistoryEntry } from './useBoardHistory'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => { for (const cleanup of cleanups.splice(0)) await cleanup() })

it('resets all history and text boundaries when a board source is replaced', async () => {
  const hook = await mountHook(() => useBoardHistory<string>('A'))
  cleanups.push(hook.unmount)
  await act(async () => {
    hook.current.beginComposition()
    hook.current.recordNodeChange('same-id', { title: 'old' }, { title: 'draft' }, 'title')
    hook.current.recordTitle('new A')
  })
  await act(async () => hook.current.resetHistory('B'))
  expect(hook.current.pastSnapshots).toEqual([])
  expect(hook.current.futureSnapshots).toEqual([])
  await act(async () => hook.current.recordNodeChange('same-id', { title: 'B node' }, { title: 'edited B' }, 'title'))
  expect(hook.current.pastSnapshots[0]).toMatchObject({ before: { title: 'B node' }, after: { title: 'edited B' }, composing: false })
  await act(async () => hook.current.recordTitle('B'))
  expect(hook.current.pastSnapshots).toHaveLength(1)
})

it('uses pending node data for changes before the next render and clears the redo branch after editing', async () => {
  const hook = await mountHook(() => useBoardHistory<string>('A'))
  cleanups.push(hook.unmount)
  await act(async () => {
    hook.current.recordNodeChange('node', { title: '' }, { title: 'a' }, 'title')
    hook.current.recordNodeChange('node', { title: '' }, { title: 'ab' }, 'title')
  })
  expect(hook.current.pastSnapshots).toHaveLength(1)
  expect(hook.current.pastSnapshots[0]).toMatchObject({ before: { title: '' }, after: { title: 'ab' } })
  const restored: BoardHistoryEntry<string>[] = []
  await act(async () => { hook.current.undo(() => 'snapshot', entry => restored.push(entry)) })
  expect(hook.current.futureSnapshots).toHaveLength(1)
  await act(async () => {
    hook.current.beginTitleEdit(); hook.current.endTitleEdit()
  })
  expect(hook.current.futureSnapshots).toHaveLength(1)
  await act(async () => hook.current.recordNodeChange('node', { title: '' }, { title: 'branch' }, 'title'))
  expect(hook.current.futureSnapshots).toEqual([])
  expect(restored[0]).toMatchObject({ kind: 'node-data' })
})

it('keeps structural snapshots between text edits and captures the inverse on undo/redo', async () => {
  const hook = await mountHook(() => useBoardHistory<string>('A', 3))
  cleanups.push(hook.unmount)
  await act(async () => {
    hook.current.recordTitle('AB')
    hook.current.pushHistoryEntry({ kind: 'snapshot', snapshot: 'one node' })
    hook.current.recordTitle('ABC')
  })
  const restored: string[] = []
  const restore = (entry: BoardHistoryEntry<string>, direction: 'before' | 'after') => {
    if (entry.kind === 'snapshot') restored.push(entry.snapshot)
    else if (entry.kind === 'board-title') restored.push(entry[direction])
  }
  await act(async () => { hook.current.undo(() => 'two nodes', restore) })
  await act(async () => { hook.current.undo(() => 'two nodes', restore) })
  await act(async () => { hook.current.redo(() => 'one node', restore) })
  expect(restored).toEqual(['AB', 'one node', 'two nodes'])
  expect(hook.current.pastSnapshots).toHaveLength(2)
})
