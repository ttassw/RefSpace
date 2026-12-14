import { describe, expect, it, vi } from 'vitest'
import { createWebProjectPersistenceAdapter } from './projectPersistenceAdapter'

describe('web project persistence adapter', () => {
  it('owns the DirectoryHandle boundary and forwards one formal save request', async () => {
    const handle = { name: 'project' } as FileSystemDirectoryHandle
    const save = vi.fn(async () => ({ ok: false, status: 'failed', errors: [] }))
    const adapter = createWebProjectPersistenceAdapter(save as never)
    const options = {
      projectId: 'project-web',
      projectTitle: 'Web project',
      activeBoardId: 'flow-a',
      activeDocument: null,
      allDocuments: [],
      folders: [],
      boardSummaries: [],
      revision: 1,
      expectedPreviousRevision: 0,
    }

    await adapter.save(handle, options)

    expect(adapter.platform).toBe('web')
    expect(save).toHaveBeenCalledWith({
      ...options,
      directoryHandle: handle,
    })
  })
})
