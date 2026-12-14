import { describe, expect, it } from 'vitest'
import { renameDirectoryRuntimeBoard } from '../lib/directoryBoardRuntime'
import type { DirectoryRuntimeState } from '../lib/flowDocumentRuntime'
import { getDefaultFlowDocument } from '../lib/flowStorage'

describe('directory board rename', () => {
  it('updates the canonical directory runtime document and marks only that board dirty', () => {
    const firstDocument = getDefaultFlowDocument('flow-first')
    const secondDocument = getDefaultFlowDocument('flow-second')
    const state: DirectoryRuntimeState = {
      boardRuntimeById: {
        [firstDocument.id]: {
          doc: firstDocument,
          dirty: false,
          lastSavedAt: 100,
        },
        [secondDocument.id]: {
          doc: secondDocument,
          dirty: false,
          lastSavedAt: 200,
        },
      },
      boardPathById: {
        [firstDocument.id]: 'boards/first.json',
        [secondDocument.id]: 'boards/second.json',
      },
    }

    const renamed = renameDirectoryRuntimeBoard(
      state,
      firstDocument.id,
      '角色设定新版',
      '2026-07-13T09:00:00.000Z',
    )

    expect(renamed.boardRuntimeById[firstDocument.id]).toMatchObject({
      dirty: true,
      lastSavedAt: 100,
      doc: {
        title: '角色设定新版',
        updatedAt: '2026-07-13T09:00:00.000Z',
      },
    })
    expect(renamed.boardRuntimeById[secondDocument.id]).toBe(state.boardRuntimeById[secondDocument.id])
    expect(renamed.boardPathById).toBe(state.boardPathById)
    expect(state.boardRuntimeById[firstDocument.id].doc.title).toBe(firstDocument.title)
    expect(state.boardRuntimeById[firstDocument.id].dirty).toBe(false)
  })

  it('leaves runtime state unchanged when the board is missing', () => {
    const state: DirectoryRuntimeState = {
      boardRuntimeById: {},
      boardPathById: {},
    }

    expect(renameDirectoryRuntimeBoard(
      state,
      'missing-board',
      '不会写入',
      '2026-07-13T09:00:00.000Z',
    )).toBe(state)
  })
})
