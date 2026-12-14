import { describe, expect, it } from 'vitest'
import {
  assertSafeProjectRevision,
  classifyProjectRecovery,
  collectTransactionBoardRevisions,
  parseProjectLockMetadata,
  parseProjectSaveTransaction,
  type ProjectSaveTransaction,
} from './projectPersistenceRecovery'

function transaction(state: ProjectSaveTransaction['state'] = 'preparing'): ProjectSaveTransaction {
  return {
    format: 'whiteboard-save-transaction-v1',
    transactionId: 'tx-1',
    baseRevision: 5,
    targetRevision: 6,
    state,
    createdAt: '2026-07-11T00:00:00.000Z',
    boardEntries: [{
      boardId: 'a',
      targetPath: 'boards/a.json',
      stagedPath: '.whiteboard-staging/tx-1/a.json',
      backupPath: '.whiteboard-staging/tx-1/a.previous.json',
      existedAtBase: true,
    }],
    manifestTargetPath: 'flow-whiteboard.flowboard-project',
    manifestStagedPath: '.whiteboard-staging/tx-1/manifest.json',
  }
}

describe('project persistence recovery classification', () => {
  it('accepts only JavaScript-safe non-negative integer revisions', () => {
    for (const invalid of [-1, 1.2, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1, '1']) {
      expect(() => assertSafeProjectRevision(invalid)).toThrow()
    }
    expect(() => assertSafeProjectRevision(Number.MAX_SAFE_INTEGER)).not.toThrow()
  })

  it.each([
    [5, [5, 5], null, 'normal', 'load'],
    [6, [6, 6], transaction('committing'), 'committed-residue', 'load-and-cleanup'],
    [5, [5, 5], transaction('preparing'), 'preparing-cleanable', 'cleanup-staging-and-load'],
    [5, [6, 5], transaction('committing'), 'partial-board-replacement', 'prompt-recovery'],
    [5, [6, 6], transaction('committing'), 'all-boards-replaced', 'prompt-recovery'],
    [6, [6, 5], transaction('committing'), 'manifest-ahead', 'fail-closed'],
    [5, [6, 5], null, 'inconsistent-without-transaction', 'fail-closed'],
  ])('classifies manifest %s and boards %j as %s', (manifestRevision, boardRevisions, currentTransaction, status, action) => {
    expect(classifyProjectRecovery({ manifestRevision, boardRevisions, transaction: currentTransaction })).toMatchObject({ status, action })
  })

  it('preserves damaged transaction metadata for diagnostics', () => {
    expect(parseProjectSaveTransaction('{ damaged')).toBeNull()
    expect(classifyProjectRecovery({
      manifestRevision: 5,
      boardRevisions: [5],
      transaction: null,
      transactionMetadataPresent: true,
    })).toMatchObject({ status: 'invalid-transaction', action: 'archive-metadata-and-load' })
    expect(classifyProjectRecovery({
      manifestRevision: 5,
      boardRevisions: [6],
      transaction: null,
      transactionMetadataPresent: true,
    })).toMatchObject({ status: 'invalid-transaction', action: 'fail-closed' })
  })

  it('loads only downward revision drift for pre-transaction manifests', () => {
    expect(classifyProjectRecovery({
      manifestRevision: 5,
      boardRevisions: [5, 3, 0],
      transaction: null,
      allowLegacyBoardRevisions: true,
    })).toMatchObject({ status: 'legacy-pretransaction', action: 'load' })
    expect(classifyProjectRecovery({
      manifestRevision: 5,
      boardRevisions: [6, 5],
      transaction: null,
      allowLegacyBoardRevisions: true,
    })).toMatchObject({ action: 'fail-closed' })
  })

  it('requires structured lock metadata and never treats age alone as permission to break a lock', () => {
    expect(parseProjectLockMetadata(JSON.stringify({
      format: 'whiteboard-project-lock-v1',
      ownerId: 'owner-1',
      pid: 123,
      createdAt: '0',
      transactionId: 'tx-1',
    }))).toMatchObject({ ownerId: 'owner-1', pid: 123, transactionId: 'tx-1' })
    expect(parseProjectLockMetadata('pid=123')).toBeNull()
    expect(parseProjectLockMetadata(JSON.stringify({
      format: 'whiteboard-project-lock-v1',
      ownerId: 'owner-1',
      pid: -1,
      createdAt: '0',
    }))).toBeNull()
  })

  it('rejects transaction paths outside their project staging and duplicate identities', () => {
    const source = transaction()
    const cases = [
      { ...source, transactionId: '../tx-1' },
      { ...source, manifestTargetPath: '../project.json' },
      { ...source, manifestStagedPath: '.whiteboard-staging/other/manifest.json' },
      { ...source, boardEntries: [{ ...source.boardEntries[0], targetPath: 'assets/file.json' }] },
      { ...source, boardEntries: [{ ...source.boardEntries[0], stagedPath: '.whiteboard-staging/tx-1/../file.json' }] },
      { ...source, boardEntries: [{ ...source.boardEntries[0], backupPath: 'boards/backup.json' }] },
      { ...source, boardEntries: [source.boardEntries[0], source.boardEntries[0]] },
    ]
    for (const invalid of cases) expect(parseProjectSaveTransaction(JSON.stringify(invalid))).toBeNull()
    expect(parseProjectSaveTransaction(JSON.stringify(source))).toEqual(source)
  })

  it('only accepts a new board outside the base manifest when its actual identity agrees', () => {
    const tx = transaction()
    tx.boardEntries.push({ boardId: 'new', targetPath: 'boards/new.json', stagedPath: '.whiteboard-staging/tx-1/new.json', existedAtBase: false })
    const options = {
      manifestRevision: 5, manifestBoards: [{ id: 'a', path: 'boards/a.json' }], transaction: tx,
      boardDocumentsByPath: new Map([['boards/a.json', { id: 'a', revision: 5 }]]),
    }
    expect(collectTransactionBoardRevisions(options)).toEqual([5, 0])
    options.boardDocumentsByPath.set('boards/new.json', { id: 'new', revision: 6 })
    expect(collectTransactionBoardRevisions(options)).toEqual([5, 6])
    options.boardDocumentsByPath.set('boards/new.json', { id: 'wrong-board', revision: 6 })
    expect(() => collectTransactionBoardRevisions(options)).toThrow('identity or path')
    expect(() => collectTransactionBoardRevisions({ ...options, manifestRevision: 6 })).toThrow()
  })

  it('does not discard transaction evidence when unchanged-looking files disagree with committed revisions', () => {
    expect(classifyProjectRecovery({
      manifestRevision: 5, boardRevisions: [4], transaction: transaction(), committedBoardRevisionsMatch: false,
    })).toMatchObject({ action: 'fail-closed' })
    expect(classifyProjectRecovery({
      manifestRevision: 5, boardRevisions: [5], transaction: transaction('committing'), committedBoardRevisionsMatch: true,
    })).toMatchObject({ action: 'cleanup-staging-and-load' })
  })
})
