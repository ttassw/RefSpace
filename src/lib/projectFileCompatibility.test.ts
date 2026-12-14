import { describe, expect, it } from 'vitest'
import {
  parseBoardFileContent,
  serializeBoardDocumentFile,
  WHITEBOARD_BOARD_FILE_FORMAT,
  WHITEBOARD_BOARD_SCHEMA_VERSION,
} from './boardFileStorage'
import { getDefaultFlowDocument } from './flowStorage'
import {
  createEmptyProjectManifest,
  parseProjectManifestContent,
  serializeProjectManifest,
  WHITEBOARD_PROJECT_FORMAT,
  WHITEBOARD_PROJECT_SCHEMA_VERSION,
} from './projectManifestStorage'

// Keep this contract test identical in the Windows and macOS repositories.
describe('cross-platform project file contract', () => {
  it('preserves manifest and board data across Windows-style paths and canonical serialization', () => {
    const document = {
      ...getDefaultFlowDocument('compat-board'),
      title: '跨平台白板',
      revision: 3,
      updatedAt: '2026-09-24T00:00:00.000Z',
    }
    const manifest = createEmptyProjectManifest({
      id: 'compat-project',
      title: '跨平台项目',
      createdAt: '2026-09-24T00:00:00.000Z',
    })
    manifest.revision = 3
    manifest.lastBoardId = document.id
    manifest.lastBoardPath = 'boards\\compat-board.board.json'
    manifest.boards = [{
      id: document.id,
      title: document.title,
      updatedAt: document.updatedAt,
      pinned: false,
      order: 0,
      path: 'boards\\compat-board.board.json',
      revision: 3,
    }]

    const parsedManifest = parseProjectManifestContent(serializeProjectManifest(manifest))
    const parsedBoard = parseBoardFileContent(
      'boards\\compat-board.board.json', serializeBoardDocumentFile(document),
    )

    expect(parsedManifest).toMatchObject({
      format: WHITEBOARD_PROJECT_FORMAT,
      schemaVersion: WHITEBOARD_PROJECT_SCHEMA_VERSION,
      revision: 3,
      lastBoardPath: 'boards/compat-board.board.json',
      boards: [{ path: 'boards/compat-board.board.json', revision: 3 }],
    })
    expect(JSON.parse(serializeBoardDocumentFile(document))).toMatchObject({
      format: WHITEBOARD_BOARD_FILE_FORMAT,
      schemaVersion: WHITEBOARD_BOARD_SCHEMA_VERSION,
      revision: 3,
    })
    expect(parsedBoard).toMatchObject({
      id: document.id,
      title: document.title,
      revision: 3,
      nodes: document.nodes,
      edges: document.edges,
    })
  })
})
