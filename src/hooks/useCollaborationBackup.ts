import { useCallback, useEffect, useRef, useState } from 'react'
import {
  assertIndependentCollaborationBackupDirectory, getCollaborationBackupDirectory,
  setCollaborationBackupDirectory, queryCollaborationBackupPermission, requestCollaborationBackupPermission,
  writeCollaborationBackup, listCollaborationBackups, readCollaborationBackup,
  type BackupEntrySummary, type CollaborationBackupBundle,
} from '../lib/collaborationBackup'

type Options = {
  projectId: string
  sourceEpoch: number
  readOnly: boolean
  sourceDirectoryHandle: FileSystemDirectoryHandle | null
  changeToken: string
  getBundle: () => Promise<CollaborationBackupBundle>
  onRestore: (bundle: CollaborationBackupBundle) => Promise<void>
  canAutoBackup: () => boolean
  intervalMs?: number
}
type PickerWindow = Window & { showDirectoryPicker?: (options: { mode: 'readwrite' }) => Promise<FileSystemDirectoryHandle> }
const failure = (error: unknown) => error instanceof Error ? error.message : '独立备份失败'

export function useCollaborationBackup(options: Options) {
  const latest = useRef(options); latest.current = options
  const [directory, setDirectory] = useState<FileSystemDirectoryHandle | null>(null)
  const [entries, setEntries] = useState<BackupEntrySummary[]>([])
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('未选择独立备份目录')
  const active = useRef<{ projectId: string; epoch: number; alive: boolean } | null>(null)
  const operationRef = useRef(false)
  const lastBackupToken = useRef<string | null>(null)
  const directoryRef = useRef<FileSystemDirectoryHandle | null>(null)
  useEffect(() => {
    const scope = { projectId: options.projectId, epoch: options.sourceEpoch, alive: true }
    active.current = scope
    directoryRef.current = null; setDirectory(null); setEntries([]); setBusy(false)
    lastBackupToken.current = latest.current.changeToken
    setStatus('未选择独立备份目录')
    void getCollaborationBackupDirectory(scope.projectId).then(async handle => {
      if (!scope.alive || active.current !== scope || !handle) return
      directoryRef.current = handle; setDirectory(handle)
      const permission = await queryCollaborationBackupPermission(handle)
      if (!scope.alive || active.current !== scope) return
      if (permission !== 'granted') { setStatus(`备份目录需要授权：${handle.name}，点击“选择备份目录”重新授权`); return }
      const list = await listCollaborationBackups(handle)
      if (scope.alive && active.current === scope) { setEntries(list); setStatus(`备份目录：${handle.name}；有修改时每 5 分钟自动备份`) }
    }).catch(error => { if (scope.alive && active.current === scope) setStatus(`备份目录读取失败：${failure(error)}`) })
    return () => { scope.alive = false }
  }, [options.projectId, options.sourceEpoch])

  const run = useCallback(async (work: (handle: FileSystemDirectoryHandle, assertCurrent: () => void) => Promise<void>, requireWrite = false) => {
    if (operationRef.current) throw new Error('备份操作正在进行，请稍候')
    const scope = active.current
    const handle = directoryRef.current
    if (!scope || !handle) throw new Error('请先选择独立备份目录')
    const assertCurrent = () => {
      if (!scope.alive || active.current !== scope || latest.current.projectId !== scope.projectId ||
        latest.current.sourceEpoch !== scope.epoch) throw new Error('项目来源已切换，已停止备份操作')
      if (requireWrite && latest.current.readOnly) throw new Error('当前画布为只读')
    }
    assertCurrent()
    operationRef.current = true; setBusy(true)
    try {
      if (await queryCollaborationBackupPermission(handle) !== 'granted') throw new Error('备份目录尚未授权，请点击“选择备份目录”授权')
      assertCurrent()
      await work(handle, assertCurrent)
    } catch (error) {
      if (scope.alive && active.current === scope) setStatus(failure(error))
      throw error
    } finally {
      operationRef.current = false
      if (scope.alive && active.current === scope) setBusy(false)
    }
  }, [])

  const refreshBackups = useCallback(async () => {
    if (!directoryRef.current) {
      const scope = active.current
      if (!scope) throw new Error('项目正在读取')
      const handle = await getCollaborationBackupDirectory(scope.projectId)
      if (!scope.alive || active.current !== scope) throw new Error('项目已切换')
      if (!handle) throw new Error('请先选择独立备份目录')
      if (await queryCollaborationBackupPermission(handle) !== 'granted') throw new Error('备份目录需要授权')
      if (!scope.alive || active.current !== scope) throw new Error('项目已切换')
      directoryRef.current = handle; setDirectory(handle)
      setStatus(`备份目录：${handle.name}；有修改时每 5 分钟自动备份`)
    }
    await run(async (handle, assertCurrent) => {
      const list = await listCollaborationBackups(handle)
      assertCurrent(); setEntries(list)
    })
  }, [run])

  const backupNow = useCallback((label = '手动备份') => run(async (handle, assertCurrent) => {
    const origin = latest.current
    const token = origin.changeToken
    setStatus('正在收集白板和引用媒体…')
    const bundle = await origin.getBundle()
    assertCurrent()
    if (bundle.snapshot.id !== origin.projectId) throw new Error('备份项目与当前项目不一致')
    setStatus('正在校验并写入独立备份…')
    const summary = await writeCollaborationBackup(handle, bundle, { sourceDirectoryHandle: origin.sourceDirectoryHandle ?? undefined, label })
    assertCurrent()
    const list = await listCollaborationBackups(handle)
    assertCurrent(); setEntries(list); lastBackupToken.current = token
    setStatus(`独立备份完成：${new Date(summary.createdAt).toLocaleString()} · ${handle.name}`)
  }, true), [run])

  const chooseDirectory = useCallback(async () => {
    if (operationRef.current) throw new Error('备份操作正在进行，请稍候')
    const scope = active.current
    if (!scope) return false
    const origin = latest.current
    if (origin.readOnly) throw new Error('当前画布为只读')
    const assertCurrent = () => {
      if (!scope.alive || active.current !== scope || latest.current.projectId !== origin.projectId || latest.current.sourceEpoch !== origin.sourceEpoch) throw new Error('项目来源已切换，请重新选择备份目录')
    }
    const picker = (window as PickerWindow).showDirectoryPicker
    if (!picker) throw new Error('当前浏览器不支持目录授权，请在 Chrome 或 Edge 中使用独立备份')
    operationRef.current = true; setBusy(true)
    try {
      // The permission request is made only from this explicit user action.
      const handle = await picker.call(window, { mode: 'readwrite' })
      assertCurrent()
      await assertIndependentCollaborationBackupDirectory(handle, origin.sourceDirectoryHandle ?? undefined)
      assertCurrent()
      if (await requestCollaborationBackupPermission(handle) !== 'granted') throw new Error('未获得备份目录写入权限')
      assertCurrent()
      const list = await listCollaborationBackups(handle)
      assertCurrent()
      await setCollaborationBackupDirectory(origin.projectId, handle)
      assertCurrent(); directoryRef.current = handle; setDirectory(handle); setEntries(list)
      setStatus(`备份目录：${handle.name}；有修改时每 5 分钟自动备份`)
      lastBackupToken.current = latest.current.changeToken
      return true
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return false
      if (scope.alive && active.current === scope) setStatus(failure(error))
      throw error
    } finally {
      operationRef.current = false
      if (scope.alive && active.current === scope) setBusy(false)
    }
  }, [])

  const restoreBackup = useCallback((id: string) => run(async (handle, assertCurrent) => {
    const restore = latest.current.onRestore
    const bundle = await readCollaborationBackup(handle, id)
    assertCurrent()
    await restore(bundle)
  }, true), [run])

  useEffect(() => {
    if (!directory || options.readOnly) return
    const timer = window.setInterval(() => {
      if (operationRef.current || !latest.current.canAutoBackup() || lastBackupToken.current === latest.current.changeToken) return
      void backupNow('自动恢复点').catch(() => undefined)
    }, options.intervalMs ?? 5 * 60 * 1000)
    return () => window.clearInterval(timer)
  }, [backupNow, directory, options.intervalMs, options.readOnly])
  return { entries, busy, status, chooseDirectory, backupNow, refreshBackups, restoreBackup }
}

export type CollaborationBackupController = ReturnType<typeof useCollaborationBackup>
