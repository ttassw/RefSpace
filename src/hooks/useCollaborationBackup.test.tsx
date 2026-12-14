import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mountHook } from '../test/mountHook'
import { useCollaborationBackup } from './useCollaborationBackup'
import {
  assertIndependentCollaborationBackupDirectory, getCollaborationBackupDirectory, setCollaborationBackupDirectory,
  queryCollaborationBackupPermission, requestCollaborationBackupPermission, writeCollaborationBackup,
  listCollaborationBackups, readCollaborationBackup, type CollaborationBackupBundle, type BackupEntrySummary,
} from '../lib/collaborationBackup'

vi.mock('../lib/collaborationBackup', () => ({
  assertIndependentCollaborationBackupDirectory: vi.fn(), getCollaborationBackupDirectory: vi.fn(), setCollaborationBackupDirectory: vi.fn(),
  queryCollaborationBackupPermission: vi.fn(), requestCollaborationBackupPermission: vi.fn(), writeCollaborationBackup: vi.fn(),
  listCollaborationBackups: vi.fn(), readCollaborationBackup: vi.fn(),
}))

const directory = { kind: 'directory', name: '独立备份目录' } as FileSystemDirectoryHandle
const bundle: CollaborationBackupBundle = { snapshot: { id: 'project', title: 'Project', updatedAt: '2026-11-04', boards: [], folders: [] }, imageAssets: [], videoAssets: [], binaryAssets: [] }
const summary: BackupEntrySummary = { id: 'backup-one', projectId: 'project', projectTitle: 'Project', label: '手动备份', createdAt: '2026-11-04T12:30:00.000Z', boardCount: 0, imageCount: 0, videoCount: 0, binaryCount: 0, totalAssetBytes: 0 }
const cleanups: Array<() => Promise<void>> = []
let picker: ReturnType<typeof vi.fn>
beforeEach(() => {
  vi.useFakeTimers()
  vi.mocked(assertIndependentCollaborationBackupDirectory).mockReset().mockResolvedValue()
  vi.mocked(getCollaborationBackupDirectory).mockReset().mockResolvedValue(null)
  vi.mocked(setCollaborationBackupDirectory).mockReset().mockResolvedValue()
  vi.mocked(queryCollaborationBackupPermission).mockReset().mockResolvedValue('granted')
  vi.mocked(requestCollaborationBackupPermission).mockReset().mockResolvedValue('granted')
  vi.mocked(writeCollaborationBackup).mockReset().mockResolvedValue(summary)
  vi.mocked(listCollaborationBackups).mockReset().mockResolvedValue([])
  vi.mocked(readCollaborationBackup).mockReset().mockResolvedValue({ ...bundle, summary })
  picker = vi.fn(async () => directory)
  vi.stubGlobal('showDirectoryPicker', picker)
})
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
  vi.useRealTimers(); vi.unstubAllGlobals()
})

type Options = Parameters<typeof useCollaborationBackup>[0]
async function mountBackup(overrides: Partial<Options> = {}) {
  let options: Options = { projectId: 'project', sourceEpoch: 1, readOnly: false, sourceDirectoryHandle: null, changeToken: 'initial',
    getBundle: vi.fn(async () => bundle), onRestore: vi.fn(async () => undefined), canAutoBackup: vi.fn(() => true), intervalMs: 1000, ...overrides }
  const hook = await mountHook(() => useCollaborationBackup(options))
  cleanups.push(hook.unmount)
  return { hook, get options() { return options }, async update(patch: Partial<Options>) { options = { ...options, ...patch }; await hook.render() } }
}
async function tick(milliseconds = 1000) { await act(async () => { await vi.advanceTimersByTimeAsync(milliseconds) }) }

it('never writes a backup or asks for directory permission without a chosen directory', async () => {
  const ui = await mountBackup()
  await ui.update({ changeToken: 'changed' }); await tick(6000)
  expect(writeCollaborationBackup).not.toHaveBeenCalled()
  expect(ui.options.getBundle).not.toHaveBeenCalled()
  expect(requestCollaborationBackupPermission).not.toHaveBeenCalled()
  expect(picker).not.toHaveBeenCalled()
  expect(ui.hook.current.status).toContain('未选择')
})

it('only requests permission from the explicit directory action, while reopening and timers only query it', async () => {
  vi.mocked(getCollaborationBackupDirectory).mockResolvedValue(directory)
  vi.mocked(queryCollaborationBackupPermission).mockResolvedValue('prompt')
  const ui = await mountBackup()
  await ui.update({ changeToken: 'changed' }); await tick(3000)
  expect(ui.hook.current.status).toContain('授权')
  expect(requestCollaborationBackupPermission).not.toHaveBeenCalled()
  expect(picker).not.toHaveBeenCalled()
  expect(writeCollaborationBackup).not.toHaveBeenCalled()
  await act(async () => ui.hook.current.chooseDirectory())
  expect(picker).toHaveBeenCalledTimes(1)
  expect(requestCollaborationBackupPermission).toHaveBeenCalledWith(directory)
  expect(setCollaborationBackupDirectory).toHaveBeenCalledWith('project', directory)
})

it('automatically backs up only a change, skips interaction, and does not repeat an unchanged successful snapshot', async () => {
  vi.mocked(getCollaborationBackupDirectory).mockResolvedValue(directory)
  let idle = true
  const ui = await mountBackup({ canAutoBackup: () => idle })
  await tick()
  expect(writeCollaborationBackup).not.toHaveBeenCalled()
  idle = false
  await ui.update({ changeToken: 'edited' }); await tick()
  expect(writeCollaborationBackup).not.toHaveBeenCalled()
  idle = true; await tick()
  expect(writeCollaborationBackup).toHaveBeenCalledTimes(1)
  expect(writeCollaborationBackup).toHaveBeenCalledWith(directory, bundle, expect.objectContaining({ label: '自动恢复点' }))
  await tick(3000)
  expect(writeCollaborationBackup).toHaveBeenCalledTimes(1)
})

it('does not restore a delayed old backup into a new source epoch or use its new callback', async () => {
  vi.mocked(getCollaborationBackupDirectory).mockResolvedValue(directory)
  let resolve!: (value: CollaborationBackupBundle & { summary: BackupEntrySummary }) => void
  vi.mocked(readCollaborationBackup).mockReturnValue(new Promise(done => { resolve = done }))
  const oldRestore = vi.fn(async () => undefined); const newRestore = vi.fn(async () => undefined)
  const ui = await mountBackup({ onRestore: oldRestore })
  let pending!: Promise<void>
  await act(async () => { pending = ui.hook.current.restoreBackup('backup-one') })
  const rejection = expect(pending).rejects.toThrow('项目来源已切换')
  await ui.update({ sourceEpoch: 2, onRestore: newRestore })
  await act(async () => { resolve({ ...bundle, summary }); await rejection })
  expect(oldRestore).not.toHaveBeenCalled()
  expect(newRestore).not.toHaveBeenCalled()
})

it('keeps failed writes visible, does not claim success, and retries the same changed token', async () => {
  vi.mocked(getCollaborationBackupDirectory).mockResolvedValue(directory)
  vi.mocked(writeCollaborationBackup).mockRejectedValueOnce(new Error('磁盘空间不足'))
  const ui = await mountBackup()
  await ui.update({ changeToken: 'edited' })
  await act(async () => { await expect(ui.hook.current.backupNow()).rejects.toThrow('磁盘空间不足') })
  expect(ui.hook.current.status).toContain('磁盘空间不足')
  expect(ui.hook.current.status).not.toContain('备份完成')
  expect(ui.hook.current.busy).toBe(false)
  await tick()
  expect(writeCollaborationBackup).toHaveBeenCalledTimes(2)
  expect(ui.hook.current.status).toContain('独立备份完成')
})

it('does not persist a rejected directory permission or write a read-only project', async () => {
  vi.mocked(requestCollaborationBackupPermission).mockResolvedValue('denied')
  const ui = await mountBackup()
  await act(async () => { await expect(ui.hook.current.chooseDirectory()).rejects.toThrow('未获得') })
  expect(setCollaborationBackupDirectory).not.toHaveBeenCalled()
  expect(ui.hook.current.status).toContain('未获得')
  await ui.update({ readOnly: true })
  await act(async () => { await expect(ui.hook.current.chooseDirectory()).rejects.toThrow('只读') })
  expect(picker).toHaveBeenCalledTimes(1)
  vi.mocked(getCollaborationBackupDirectory).mockResolvedValue(directory)
  const readonly = await mountBackup({ readOnly: true })
  await act(async () => { await expect(readonly.hook.current.backupNow()).rejects.toThrow('只读') })
  await readonly.update({ changeToken: 'read-only-change' }); await tick(3000)
  expect(writeCollaborationBackup).not.toHaveBeenCalled()
})

it('keeps an explicit directory choice exclusive until permission and association complete', async () => {
  let resolve!: (handle: FileSystemDirectoryHandle) => void
  const pendingPicker = vi.fn(() => new Promise<FileSystemDirectoryHandle>(done => { resolve = done }))
  vi.stubGlobal('showDirectoryPicker', pendingPicker)
  const ui = await mountBackup()
  let first!: Promise<boolean>; let rejectedDuplicate!: Promise<void>
  await act(async () => {
    first = ui.hook.current.chooseDirectory()
    rejectedDuplicate = expect(ui.hook.current.chooseDirectory()).rejects.toThrow('备份操作正在进行')
  })
  expect(ui.hook.current.busy).toBe(true)
  await act(async () => { resolve(directory); await first; await rejectedDuplicate })
  expect(pendingPicker).toHaveBeenCalledTimes(1)
  expect(setCollaborationBackupDirectory).toHaveBeenCalledTimes(1)
  expect(ui.hook.current.busy).toBe(false)
})

it('returns false after picker cancellation without requesting permission, replacing the directory or creating an initial backup', async () => {
  vi.mocked(getCollaborationBackupDirectory).mockResolvedValue(directory)
  picker.mockRejectedValue(new DOMException('User cancelled', 'AbortError'))
  const ui = await mountBackup()
  const previousStatus = ui.hook.current.status
  let chosen: boolean | undefined
  await act(async () => { chosen = await ui.hook.current.chooseDirectory() })
  expect(chosen).toBe(false)
  expect(setCollaborationBackupDirectory).not.toHaveBeenCalled()
  expect(requestCollaborationBackupPermission).not.toHaveBeenCalled()
  expect(ui.hook.current.status).toBe(previousStatus)
  expect(ui.hook.current.busy).toBe(false)
  await tick()
  expect(writeCollaborationBackup).not.toHaveBeenCalled()
})
