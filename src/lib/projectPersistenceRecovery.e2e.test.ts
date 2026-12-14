import { readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Node } from 'reactflow'
import { buildBoardFileName, serializeBoardDocumentFile } from './boardFileStorage'
import { createProjectInParentDirectory, openExistingProjectDirectory } from './browserProjectDirectorySafety'
import { loadProjectFromDirectory, recoverProjectSaveTransaction } from './projectDirectoryStorage'
import {
  PROJECT_SAVE_TRANSACTION_FILENAME,
} from './projectPersistenceRecovery'
import { saveCurrentProject, type SaveFailurePoint } from './projectPersistenceService'
import type { StoredFlowDocument, StoredFlowSummary, StoredNodeData } from './flowStorage'
import { createRealE2eDirectory, NodeDirectoryHandle } from '../test/nodeFileSystemAccess'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => Promise.all(cleanups.splice(0).map((cleanup) => cleanup())))

function document(id: string, label: string): StoredFlowDocument {
  const node: Node<StoredNodeData> = {
    id: `${id}-node`,
    type: 'editableText',
    position: { x: id === 'a' ? 10 : 200, y: 20 },
    data: { title: label, contentHtml: `<div>${label}</div>`, promptBlocks: [], tone: 'mist' },
  }
  return {
    schemaVersion: 1,
    revision: 0,
    id,
    title: `Board ${id}`,
    updatedAt: '2026-07-11T00:00:00.000Z',
    canvasColor: 'mist',
    nodes: [node],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 },
  }
}

function summary(item: StoredFlowDocument, order: number): StoredFlowSummary {
  return {
    id: item.id,
    title: item.title,
    updatedAt: item.updatedAt,
    pinned: false,
    order,
    canvasColor: item.canvasColor,
    nodeCount: item.nodes.length,
    edgeCount: item.edges.length,
    previewNodes: [],
  }
}

async function createBaseProject() {
  const temp = await createRealE2eDirectory()
  cleanups.push(temp.cleanup)
  const boardA = document('a', 'base-a')
  const created = await createProjectInParentDirectory({
    parentDirectoryHandle: temp.handle,
    projectName: '恢复 测试项目',
    projectId: 'recovery-project',
    initialDocument: boardA,
  })
  if (created.status !== 'success') throw new Error(`Create failed: ${created.status}`)
  const boardB = document('b', 'base-b')
  const baseDocuments = [boardA, boardB]
  const baseSave = await saveCurrentProject({
    directoryHandle: created.directoryHandle,
    projectId: 'recovery-project',
    projectTitle: '恢复 测试项目',
    activeBoardId: 'a',
    activeDocument: boardA,
    allDocuments: baseDocuments,
    folders: [],
    boardSummaries: baseDocuments.map(summary),
    revision: 1,
    expectedPreviousRevision: 0,
  })
  if (baseSave.status !== 'success') throw new Error(`Base save failed: ${baseSave.stage}`)
  return {
    directoryHandle: created.directoryHandle,
    projectPath: join(temp.path, '恢复 测试项目'),
    targetDocuments: [document('a', 'target-a'), document('b', 'target-b')],
  }
}

async function interruptAt(point: SaveFailurePoint) {
  const project = await createBaseProject()
  const result = await saveCurrentProject({
    directoryHandle: project.directoryHandle,
    projectId: 'recovery-project',
    projectTitle: '恢复 测试项目',
    activeBoardId: 'a',
    activeDocument: project.targetDocuments[0],
    allDocuments: project.targetDocuments,
    folders: [],
    boardSummaries: project.targetDocuments.map(summary),
    revision: 2,
    expectedPreviousRevision: 1,
    failureInjector: (current) => {
      if (current === point) throw new Error(`Injected crash at ${point}`)
    },
  })
  expect(result.status).toBe('failed')
  return project
}

async function transactionExists(projectPath: string) {
  try {
    await stat(join(projectPath, PROJECT_SAVE_TRANSACTION_FILENAME))
    return true
  } catch {
    return false
  }
}

async function interruptNewBoardAt(point: SaveFailurePoint, existingNewBoard = false) {
  const project = await createBaseProject()
  const loaded = await loadProjectFromDirectory(project.directoryHandle)
  const documents = [...loaded.snapshot.boards.map(board => board.document), document('new', 'new-board')]
  if (existingNewBoard) {
    await writeFile(join(project.projectPath, 'boards', buildBoardFileName(documents[2])), serializeBoardDocumentFile(document('new', 'orphan-original')))
  }
  const result = await saveCurrentProject({
    directoryHandle: project.directoryHandle, projectId: 'recovery-project', projectTitle: loaded.snapshot.title,
    activeBoardId: 'a', activeDocument: documents[0], allDocuments: documents,
    folders: [], boardSummaries: documents.map(summary), revision: 2, expectedPreviousRevision: 1,
    failureInjector: current => { if (current === point) throw new Error(`Injected new-board crash at ${point}`) },
  })
  expect(result.status).toBe('failed')
  return project
}

describe('project transaction crash recovery E2E', () => {
  it('offers explicit recovery through the normal project-open entry and reopens the base', async () => {
    const project = await interruptAt('after-first-board-replaced')
    let prompts = 0
    const opened = await openExistingProjectDirectory(project.directoryHandle, {
      skipPermissionCheck: true,
      onRecoveryRequired: async error => {
        prompts += 1
        expect(error.decision).toMatchObject({ status: 'partial-board-replacement' })
        return 'restore-base'
      },
    })
    expect(prompts).toBe(1)
    expect(opened.status).toBe('success')
    if (opened.status === 'success') expect(opened.project.manifest.revision).toBe(1)
    expect(await transactionExists(project.projectPath)).toBe(false)
  })

  it('cancelling the project-open recovery prompt leaves all recovery evidence and formal files unchanged', async () => {
    const project = await interruptAt('after-first-board-replaced')
    const txText = await readFile(join(project.projectPath, PROJECT_SAVE_TRANSACTION_FILENAME), 'utf8')
    const tx = JSON.parse(txText)
    const before = await Promise.all(tx.boardEntries.map((entry: { targetPath: string }) => readFile(join(project.projectPath, entry.targetPath), 'utf8')))
    const opened = await openExistingProjectDirectory(project.directoryHandle, {
      skipPermissionCheck: true, onRecoveryRequired: async () => null,
    })
    expect(opened.status).toBe('cancelled')
    expect(await readFile(join(project.projectPath, PROJECT_SAVE_TRANSACTION_FILENAME), 'utf8')).toBe(txText)
    expect(await Promise.all(tx.boardEntries.map((entry: { targetPath: string }) => readFile(join(project.projectPath, entry.targetPath), 'utf8')))).toEqual(before)
  })

  it('project-open recovery rejects a damaged backup before changing an earlier formal file', async () => {
    const project = await interruptAt('after-manifest-staged')
    const tx = JSON.parse(await readFile(join(project.projectPath, PROJECT_SAVE_TRANSACTION_FILENAME), 'utf8'))
    const before = await readFile(join(project.projectPath, tx.boardEntries[0].targetPath), 'utf8')
    await writeFile(join(project.projectPath, tx.boardEntries[1].backupPath), '{ damaged backup')
    const opened = await openExistingProjectDirectory(project.directoryHandle, {
      skipPermissionCheck: true, onRecoveryRequired: async () => 'restore-base',
    })
    expect(opened).toMatchObject({ status: 'failed', errors: [{ code: 'recovery-failed' }] })
    expect(await readFile(join(project.projectPath, tx.boardEntries[0].targetPath), 'utf8')).toBe(before)
    expect(await transactionExists(project.projectPath)).toBe(true)
  })

  it('completes a verified target through the normal project-open entry', async () => {
    const project = await interruptNewBoardAt('after-manifest-staged')
    const opened = await openExistingProjectDirectory(project.directoryHandle, {
      skipPermissionCheck: true, onRecoveryRequired: async () => 'complete-target',
    })
    expect(opened.status).toBe('success')
    if (opened.status === 'success') {
      expect(opened.project.manifest.revision).toBe(2)
      expect(opened.project.snapshot.boards.map(board => board.document.id)).toEqual(['a', 'b', 'new'])
    }
    expect(await transactionExists(project.projectPath)).toBe(false)
  })

  it('keeps a revision mismatch without transaction evidence invalid and never offers recovery', async () => {
    const project = await createBaseProject()
    const base = await loadProjectFromDirectory(project.directoryHandle)
    const boardPath = base.manifest.boards[0].path
    const raw = JSON.parse(await readFile(join(project.projectPath, boardPath), 'utf8'))
    raw.revision = 2
    raw.document.revision = 2
    await writeFile(join(project.projectPath, boardPath), JSON.stringify(raw))
    let prompts = 0
    const opened = await openExistingProjectDirectory(project.directoryHandle, {
      skipPermissionCheck: true, onRecoveryRequired: async () => { prompts += 1; return 'restore-base' },
    })
    expect(opened).toMatchObject({ status: 'invalid', errors: [{ code: 'board-revision-mismatch' }] })
    expect(prompts).toBe(0)
    expect(await transactionExists(project.projectPath)).toBe(false)
  })

  it.each<SaveFailurePoint>([
    'after-transaction-created', 'after-first-board-staged', 'after-all-boards-staged',
  ])('opens the committed project after a new-board save is interrupted at %s', async point => {
    const project = await interruptNewBoardAt(point)
    const reopened = await loadProjectFromDirectory(new NodeDirectoryHandle(project.projectPath) as unknown as FileSystemDirectoryHandle)
    expect(reopened.manifest.revision).toBe(1)
    expect(reopened.snapshot.boards.map(board => board.document.id)).toEqual(['a', 'b'])
    expect(await transactionExists(project.projectPath)).toBe(false)
  })

  it('recognizes replacement of a newly added board and can explicitly restore the base', async () => {
    const project = await interruptNewBoardAt('after-all-boards-replaced')
    const handle = new NodeDirectoryHandle(project.projectPath) as unknown as FileSystemDirectoryHandle
    await expect(loadProjectFromDirectory(handle)).rejects.toMatchObject({
      decision: { status: 'all-boards-replaced', action: 'prompt-recovery' },
    })
    const recovered = await recoverProjectSaveTransaction(handle, 'restore-base')
    expect(recovered.snapshot.boards.map(board => board.document.id)).toEqual(['a', 'b'])
    expect(recovered.manifest.revision).toBe(1)
    expect(await transactionExists(project.projectPath)).toBe(false)
  })

  it('restores a pre-existing unreferenced board file instead of deleting it during rollback', async () => {
    const project = await interruptNewBoardAt('after-all-boards-replaced', true)
    const recovered = await recoverProjectSaveTransaction(project.directoryHandle, 'restore-base')
    expect(recovered.snapshot.boards.map(board => board.document.id)).toEqual(['a', 'b'])
    const path = join(project.projectPath, 'boards', buildBoardFileName(document('new', 'orphan-original')))
    const restored = JSON.parse(await readFile(path, 'utf8'))
    expect(restored.document.nodes[0].data.title).toBe('orphan-original')
    expect(restored.revision).toBe(0)
  })

  it('archives damaged metadata only when the committed files agree, then permits a subsequent save', async () => {
    const project = await createBaseProject()
    const damaged = '{ damaged transaction evidence'
    await writeFile(join(project.projectPath, PROJECT_SAVE_TRANSACTION_FILENAME), damaged)
    const reopened = await loadProjectFromDirectory(new NodeDirectoryHandle(project.projectPath) as unknown as FileSystemDirectoryHandle)
    expect(reopened.manifest.revision).toBe(1)
    expect(await transactionExists(project.projectPath)).toBe(false)
    const archives = (await readdir(project.projectPath)).filter(name => name.startsWith('.whiteboard-transaction-damaged-'))
    expect(archives).toHaveLength(1)
    expect(await readFile(join(project.projectPath, archives[0]), 'utf8')).toBe(damaged)
    const docs = reopened.snapshot.boards.map(board => board.document)
    const saved = await saveCurrentProject({
      directoryHandle: project.directoryHandle, projectId: reopened.snapshot.id, projectTitle: reopened.snapshot.title,
      activeBoardId: 'a', activeDocument: docs[0], allDocuments: docs, folders: [], boardSummaries: docs.map(summary),
      revision: 2, expectedPreviousRevision: 1,
    })
    expect(saved.status).toBe('success')
  })

  it('retains the blocking metadata if writing its diagnostic copy fails', async () => {
    const project = await createBaseProject()
    const damaged = '{ damaged transaction evidence'
    await writeFile(join(project.projectPath, PROJECT_SAVE_TRANSACTION_FILENAME), damaged)
    const handle = new NodeDirectoryHandle(project.projectPath, {
      failWrite: path => path.includes('.whiteboard-transaction-damaged-'),
    }) as unknown as FileSystemDirectoryHandle
    await expect(loadProjectFromDirectory(handle)).rejects.toThrow('Injected write failure')
    expect(await readFile(join(project.projectPath, PROJECT_SAVE_TRANSACTION_FILENAME), 'utf8')).toBe(damaged)
  })

  it('validates every base backup before restoring any formal board', async () => {
    const project = await interruptAt('after-all-boards-replaced')
    const tx = JSON.parse(await readFile(join(project.projectPath, PROJECT_SAVE_TRANSACTION_FILENAME), 'utf8'))
    const before = await readFile(join(project.projectPath, tx.boardEntries[0].targetPath), 'utf8')
    await writeFile(join(project.projectPath, tx.boardEntries[1].backupPath), '{ damaged backup')
    await expect(recoverProjectSaveTransaction(project.directoryHandle, 'restore-base')).rejects.toThrow()
    expect(await readFile(join(project.projectPath, tx.boardEntries[0].targetPath), 'utf8')).toBe(before)
    expect(await transactionExists(project.projectPath)).toBe(true)
  })

  it('validates the complete target manifest before replacing the committed manifest', async () => {
    const project = await interruptAt('after-manifest-staged')
    const tx = JSON.parse(await readFile(join(project.projectPath, PROJECT_SAVE_TRANSACTION_FILENAME), 'utf8'))
    const before = await readFile(join(project.projectPath, tx.manifestTargetPath), 'utf8')
    const staged = JSON.parse(await readFile(join(project.projectPath, tx.manifestStagedPath), 'utf8'))
    staged.boards[0].path = 'boards/missing.board.json'
    await writeFile(join(project.projectPath, tx.manifestStagedPath), JSON.stringify(staged))
    await expect(recoverProjectSaveTransaction(project.directoryHandle, 'complete-target')).rejects.toThrow()
    expect(await readFile(join(project.projectPath, tx.manifestTargetPath), 'utf8')).toBe(before)
    expect(await transactionExists(project.projectPath)).toBe(true)
  })

  it.each<SaveFailurePoint>([
    'after-transaction-created',
    'after-first-board-staged',
    'after-all-boards-staged',
  ])('cleans safe preparing residue after %s and opens base revision', async (point) => {
    const project = await interruptAt(point)
    expect(await transactionExists(project.projectPath)).toBe(true)
    const reopened = await loadProjectFromDirectory(
      new NodeDirectoryHandle(project.projectPath) as unknown as FileSystemDirectoryHandle,
    )
    expect(reopened.manifest.revision).toBe(1)
    expect(reopened.snapshot.boards.map((board) => board.document.revision)).toEqual([1, 1])
    expect(await transactionExists(project.projectPath)).toBe(false)
  })

  it('detects a partial formal board replacement and preserves recovery evidence', async () => {
    const project = await interruptAt('after-first-board-replaced')
    const freshHandle = new NodeDirectoryHandle(project.projectPath) as unknown as FileSystemDirectoryHandle
    await expect(loadProjectFromDirectory(freshHandle)).rejects.toMatchObject({
      name: 'ProjectRecoveryRequiredError',
      decision: { status: 'partial-board-replacement', action: 'prompt-recovery' },
    })
    expect(await transactionExists(project.projectPath)).toBe(true)
    const recovered = await recoverProjectSaveTransaction(freshHandle, 'restore-base')
    expect(recovered.manifest.revision).toBe(1)
    expect(recovered.snapshot.boards.map((board) => board.document.revision)).toEqual([1, 1])
    expect(await transactionExists(project.projectPath)).toBe(false)
  })

  it('can explicitly complete a fully replaced target revision', async () => {
    const project = await interruptAt('after-manifest-staged')
    const handle = new NodeDirectoryHandle(project.projectPath) as unknown as FileSystemDirectoryHandle
    const recovered = await recoverProjectSaveTransaction(handle, 'complete-target')
    expect(recovered.manifest.revision).toBe(2)
    expect(recovered.snapshot.boards.map((board) => board.document.revision)).toEqual([2, 2])
    expect(await transactionExists(project.projectPath)).toBe(false)
  })

  it.each<SaveFailurePoint>([
    'after-all-boards-replaced',
    'before-manifest-write',
    'after-manifest-staged',
  ])('detects all target boards without a manifest commit after %s', async (point) => {
    const project = await interruptAt(point)
    await expect(loadProjectFromDirectory(
      new NodeDirectoryHandle(project.projectPath) as unknown as FileSystemDirectoryHandle,
    )).rejects.toMatchObject({
      name: 'ProjectRecoveryRequiredError',
      decision: { status: 'all-boards-replaced', action: 'prompt-recovery' },
    })
    expect(await transactionExists(project.projectPath)).toBe(true)
  })

  it.each<SaveFailurePoint>([
    'after-manifest-replaced',
    'before-transaction-cleanup',
  ])('loads committed target revision and cleans residue after %s', async (point) => {
    const project = await interruptAt(point)
    const reopened = await loadProjectFromDirectory(
      new NodeDirectoryHandle(project.projectPath) as unknown as FileSystemDirectoryHandle,
    )
    expect(reopened.manifest.revision).toBe(2)
    expect(reopened.snapshot.boards.map((board) => board.document.revision)).toEqual([2, 2])
    expect(await transactionExists(project.projectPath)).toBe(false)
  })

  it('fails closed on damaged transaction metadata when formal files are inconsistent', async () => {
    const project = await interruptAt('after-first-board-replaced')
    await readFile(join(project.projectPath, PROJECT_SAVE_TRANSACTION_FILENAME), 'utf8')
    const handle = new NodeDirectoryHandle(project.projectPath) as unknown as FileSystemDirectoryHandle
    const txHandle = await handle.getFileHandle(PROJECT_SAVE_TRANSACTION_FILENAME)
    const writable = await txHandle.createWritable()
    await writable.write('{ damaged')
    await writable.close()
    await expect(loadProjectFromDirectory(
      new NodeDirectoryHandle(project.projectPath) as unknown as FileSystemDirectoryHandle,
    )).rejects.toMatchObject({
      name: 'ProjectRecoveryRequiredError',
      decision: { status: 'invalid-transaction', action: 'fail-closed' },
    })
    expect(await transactionExists(project.projectPath)).toBe(true)
  })
})
