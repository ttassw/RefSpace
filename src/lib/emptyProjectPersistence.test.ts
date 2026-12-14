import { afterEach, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createProjectInParentDirectory, openExistingProjectDirectory } from './browserProjectDirectorySafety'
import { getDefaultFlowDocument } from './flowStorage'
import { loadProjectFromDirectory } from './projectDirectoryStorage'
import { saveCurrentProject } from './projectPersistenceService'
import { createRealE2eDirectory } from '../test/nodeFileSystemAccess'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => { await Promise.all(cleanups.splice(0).map(cleanup => cleanup())) })

it('saves and reopens an empty project after deleting its final board, retaining folders', async () => {
  const directory = await createRealE2eDirectory()
  cleanups.push(directory.cleanup)
  const created = await createProjectInParentDirectory({
    parentDirectoryHandle: directory.handle, projectName: '空 项目', projectId: 'empty-project',
    initialDocument: { ...getDefaultFlowDocument('last-board'), nodes: [], edges: [] },
  })
  expect(created.status).toBe('success')
  if (created.status !== 'success') throw new Error('fixture creation failed')
  const saved = await saveCurrentProject({
    directoryHandle: created.directoryHandle, projectId: 'empty-project', projectTitle: '空 项目',
    activeBoardId: '', activeDocument: null, allDocuments: [], boardSummaries: [],
    folders: [{ id: 'references', name: '参考资料', order: 0 }], dirtyBoardIds: [],
    revision: 1, expectedPreviousRevision: 0,
  })
  expect(saved.status).toBe('success')
  if (saved.status !== 'success') throw new Error(saved.message)
  expect(saved.savedBoardIds).toEqual([])
  expect(saved.activeBoardId).toBe('')
  expect(saved.activeBoardPath).toBe('')
  const manifest = JSON.parse(await readFile(join(directory.path, '空 项目', saved.manifestPath), 'utf8'))
  expect(manifest.boards).toEqual([])
  expect(manifest.lastBoardId).toBeUndefined()
  expect(manifest.lastBoardPath).toBeUndefined()
  const reopened = await loadProjectFromDirectory(created.directoryHandle)
  expect(reopened.snapshot.boards).toEqual([])
  expect(reopened.snapshot.folders).toEqual([{ id: 'references', name: '参考资料', order: 0 }])
  expect(reopened.snapshot.lastFlowId).toBeUndefined()
  expect(reopened.manifest.revision).toBe(1)
  const opened = await openExistingProjectDirectory(created.directoryHandle)
  if (opened.status !== 'success') throw new Error(JSON.stringify(opened))
  expect(opened.status).toBe('success')
})


it('creates a new empty formal project through the full-copy save path', async () => {
  const directory = await createRealE2eDirectory()
  cleanups.push(directory.cleanup)
  const saved = await saveCurrentProject({
    directoryHandle: directory.handle, projectId: 'blank-project', projectTitle: 'Blank',
    activeBoardId: '', activeDocument: null, allDocuments: [], boardSummaries: [], folders: [],
    dirtyBoardIds: [], saveKind: 'full-copy', revision: 1, expectedPreviousRevision: 0,
  })
  expect(saved.status).toBe('success')
  if (saved.status !== 'success') throw new Error(saved.message)
  const reopened = await openExistingProjectDirectory(directory.handle)
  if (reopened.status !== 'success') throw new Error(JSON.stringify(reopened))
  expect(reopened.project.snapshot).toMatchObject({ id: 'blank-project', boards: [], folders: [] })
})
