import { afterEach, beforeEach, expect, it } from 'vitest'
import { mountHook } from '../test/mountHook'
import { projectSaveSession } from '../lib/projectSaveSession'
import { useEditorOperationScope } from './useEditorOperationScope'

const cleanups: Array<() => Promise<void>> = []
beforeEach(() => Object.assign(projectSaveSession, { projectId: 'P', generation: 1, revision: 0 }))
afterEach(async () => { await Promise.all(cleanups.splice(0).map(cleanup => cleanup())) })

async function subject() {
  let scope = { projectId: 'P', boardId: 'B', sourceEpoch: 1, isReadonly: false }
  const hook = await mountHook(() => useEditorOperationScope(scope))
  cleanups.push(hook.unmount)
  return { hook, async change(patch: Partial<typeof scope>) { scope = { ...scope, ...patch }; await hook.render() } }
}

it('allows the current editor to commit while document edits advance revision', async () => {
  const { hook } = await subject()
  const operation = hook.current()
  projectSaveSession.revision += 1
  expect(operation.isCurrent()).toBe(true)
  expect(() => operation.assertCurrent()).not.toThrow()
})

it.each([
  { projectId: 'Q' }, { boardId: 'C' }, { sourceEpoch: 2 }, { isReadonly: true },
])('rejects stale media after an editor context change: %j', async patch => {
  const { hook, change } = await subject()
  const operation = hook.current()
  await change(patch)
  expect(operation.isCurrent()).toBe(false)
  expect(() => operation.assertCurrent()).toThrow('未写入画布')
})

it('rejects a same-ID reload and does not revive after returning to the original source', async () => {
  const { hook, change } = await subject()
  const operation = hook.current()
  projectSaveSession.generation += 1
  await change({ sourceEpoch: 2 })
  await change({ sourceEpoch: 1 })
  expect(operation.isCurrent()).toBe(false)
  expect(hook.current().isCurrent()).toBe(true)
})

it('does not allow a decoded asset to publish after unmount', async () => {
  const { hook } = await subject()
  const operation = hook.current()
  await hook.unmount()
  cleanups.pop()
  expect(operation.isCurrent()).toBe(false)
})
