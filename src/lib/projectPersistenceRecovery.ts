export const PROJECT_SAVE_TRANSACTION_FORMAT = 'whiteboard-save-transaction-v1'
export const PROJECT_SAVE_TRANSACTION_FILENAME = '.whiteboard-transaction.json'
export const PROJECT_SAVE_STAGING_DIRECTORY = '.whiteboard-staging'
export const PROJECT_SAVE_LOCK_FILENAME = '.flow-whiteboard-project-save.lock'
export const MAX_SAFE_PROJECT_REVISION = Number.MAX_SAFE_INTEGER

export type ProjectSaveTransactionState = 'preparing' | 'boards-written' | 'committing'

export type ProjectLockMetadata = {
  format: 'whiteboard-project-lock-v1'
  ownerId: string
  pid: number
  createdAt: string
  transactionId?: string
}

export function parseProjectLockMetadata(rawText: string): ProjectLockMetadata | null {
  let input: unknown
  try {
    input = JSON.parse(rawText)
  } catch {
    return null
  }
  if (!isRecord(input)
    || input.format !== 'whiteboard-project-lock-v1'
    || typeof input.ownerId !== 'string' || !input.ownerId.trim()
    || !Number.isSafeInteger(input.pid) || Number(input.pid) < 0
    || typeof input.createdAt !== 'string' || !input.createdAt.trim()) return null
  return {
    format: 'whiteboard-project-lock-v1',
    ownerId: input.ownerId,
    pid: Number(input.pid),
    createdAt: input.createdAt,
    transactionId: typeof input.transactionId === 'string' && input.transactionId.trim()
      ? input.transactionId
      : undefined,
  }
}

export type ProjectSaveTransactionEntry = {
  boardId: string
  targetPath: string
  stagedPath: string
  backupPath?: string
  existedAtBase: boolean
}

export type ProjectSaveTransaction = {
  format: typeof PROJECT_SAVE_TRANSACTION_FORMAT
  transactionId: string
  baseRevision: number
  targetRevision: number
  state: ProjectSaveTransactionState
  createdAt: string
  boardEntries: ProjectSaveTransactionEntry[]
  manifestTargetPath: string
  manifestStagedPath: string
}

export type ProjectRevisionConsistency =
  | 'normal'
  | 'committed-residue'
  | 'preparing-cleanable'
  | 'all-boards-replaced'
  | 'partial-board-replacement'
  | 'manifest-ahead'
  | 'inconsistent-without-transaction'
  | 'invalid-transaction'
  | 'legacy-pretransaction'

export type ProjectRecoveryDecision = {
  status: ProjectRevisionConsistency
  action: 'load' | 'load-and-cleanup' | 'cleanup-staging-and-load' | 'archive-metadata-and-load' | 'prompt-recovery' | 'fail-closed'
  reason: string
}

export function assertSafeProjectRevision(value: unknown, label = 'revision'): asserts value is number {
  if (!Number.isSafeInteger(value) || Number(value) < 0 || Number(value) > MAX_SAFE_PROJECT_REVISION) {
    throw new Error(`${label} must be an integer between 0 and Number.MAX_SAFE_INTEGER`)
  }
}

export function assertRevisionTransition(baseRevision: unknown, targetRevision: unknown) {
  assertSafeProjectRevision(baseRevision, 'baseRevision')
  assertSafeProjectRevision(targetRevision, 'targetRevision')
  if (targetRevision !== baseRevision + 1) {
    throw new Error(`targetRevision must equal baseRevision + 1; received ${baseRevision} -> ${targetRevision}`)
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function safeRelativePath(value: unknown): string | null {
  if (typeof value !== 'string' || !value || /^[\\/]|^[a-z]:/i.test(value)) return null
  const parts = value.replace(/\\/g, '/').split('/')
  if (parts.some(part => !part || part === '.' || part === '..' || [...part].some(character => character.charCodeAt(0) < 32))) return null
  return parts.join('/')
}

export function parseProjectSaveTransaction(rawText: string): ProjectSaveTransaction | null {
  let input: unknown
  try {
    input = JSON.parse(rawText)
  } catch {
    return null
  }
  if (!isRecord(input) || input.format !== PROJECT_SAVE_TRANSACTION_FORMAT) return null
  if (!['preparing', 'boards-written', 'committing'].includes(String(input.state))) return null
  if (typeof input.transactionId !== 'string' || !/^[a-z0-9_-]+$/i.test(input.transactionId)) return null
  if (typeof input.createdAt !== 'string' || !input.createdAt.trim()) return null
  if (typeof input.manifestTargetPath !== 'string' || !input.manifestTargetPath.trim()) return null
  if (typeof input.manifestStagedPath !== 'string' || !input.manifestStagedPath.trim()) return null
  if (!Array.isArray(input.boardEntries)) return null
  const stagingPrefix = `${PROJECT_SAVE_STAGING_DIRECTORY}/${input.transactionId}/`
  const manifestTargetPath = safeRelativePath(input.manifestTargetPath)
  const manifestStagedPath = safeRelativePath(input.manifestStagedPath)
  if (!manifestTargetPath || manifestTargetPath.includes('/')
    || !manifestStagedPath?.startsWith(stagingPrefix)) return null
  try {
    assertRevisionTransition(input.baseRevision, input.targetRevision)
  } catch {
    return null
  }
  const boardEntries: ProjectSaveTransactionEntry[] = []
  const boardIds = new Set<string>()
  const paths = new Set([manifestTargetPath, manifestStagedPath])
  for (const entry of input.boardEntries) {
    if (!isRecord(entry)
      || typeof entry.boardId !== 'string' || !entry.boardId.trim()
      || typeof entry.targetPath !== 'string' || !entry.targetPath.trim()
      || typeof entry.stagedPath !== 'string' || !entry.stagedPath.trim()
      || typeof entry.existedAtBase !== 'boolean') return null
    const targetPath = safeRelativePath(entry.targetPath)
    const stagedPath = safeRelativePath(entry.stagedPath)
    const backupPath = entry.backupPath === undefined ? undefined : safeRelativePath(entry.backupPath)
    if (boardIds.has(entry.boardId) || !targetPath?.startsWith('boards/')
      || !stagedPath?.startsWith(stagingPrefix)
      || (entry.backupPath !== undefined && !backupPath?.startsWith(stagingPrefix))) return null
    const entryPaths = [targetPath, stagedPath, ...(backupPath ? [backupPath] : [])]
    if (entryPaths.some(path => paths.has(path)) || new Set(entryPaths).size !== entryPaths.length) return null
    boardIds.add(entry.boardId)
    entryPaths.forEach(path => paths.add(path))
    boardEntries.push({
      boardId: entry.boardId,
      targetPath,
      stagedPath,
      backupPath: backupPath ?? undefined,
      existedAtBase: entry.existedAtBase,
    })
  }
  return {
    format: PROJECT_SAVE_TRANSACTION_FORMAT,
    transactionId: input.transactionId,
    baseRevision: input.baseRevision as number,
    targetRevision: input.targetRevision as number,
    state: input.state as ProjectSaveTransactionState,
    createdAt: input.createdAt,
    boardEntries,
    manifestTargetPath,
    manifestStagedPath,
  }
}

/** Validate transaction identity against both the committed index and actual target files.
 * New boards are absent from the base manifest until its final atomic replacement.
 */
export function collectTransactionBoardRevisions(options: {
  manifestRevision: number
  manifestBoards: Array<{ id: string; path: string }>
  boardDocumentsByPath: ReadonlyMap<string, { id: string; revision?: number }>
  transaction: ProjectSaveTransaction
}) {
  const { transaction } = options
  const manifestById = new Map(options.manifestBoards.map(board => [board.id, board]))
  const manifestByPath = new Map(options.manifestBoards.map(board => [safeRelativePath(board.path), board]))
  return transaction.boardEntries.map(entry => {
    const committed = manifestById.get(entry.boardId)
    const targetDocument = options.boardDocumentsByPath.get(entry.targetPath)
    const invalid = committed
      ? safeRelativePath(committed.path) !== entry.targetPath
      : options.manifestRevision !== transaction.baseRevision || manifestByPath.has(entry.targetPath)
    if (invalid || (targetDocument && targetDocument.id !== entry.boardId)) {
      throw new ProjectRecoveryRequiredError({
        status: 'invalid-transaction', action: 'fail-closed',
        reason: 'Transaction board identity or path does not match the committed project.',
      }, transaction)
    }
    return targetDocument?.revision ?? 0
  })
}

export function damagedTransactionArchivePath() {
  return `.whiteboard-transaction-damaged-${crypto.randomUUID()}.json`
}

export function serializeProjectSaveTransaction(transaction: ProjectSaveTransaction) {
  assertRevisionTransition(transaction.baseRevision, transaction.targetRevision)
  return JSON.stringify(transaction, null, 2)
}

export function classifyProjectRecovery(options: {
  manifestRevision: number
  boardRevisions: number[]
  transaction: ProjectSaveTransaction | null
  transactionMetadataPresent?: boolean
  allowLegacyBoardRevisions?: boolean
  committedBoardRevisionsMatch?: boolean
}): ProjectRecoveryDecision {
  const { manifestRevision, boardRevisions, transaction } = options
  assertSafeProjectRevision(manifestRevision, 'manifestRevision')
  boardRevisions.forEach((revision, index) => assertSafeProjectRevision(revision, `boardRevision[${index}]`))
  if (options.transactionMetadataPresent && !transaction) {
    const allMatch = options.committedBoardRevisionsMatch
      ?? boardRevisions.every((revision) => revision === manifestRevision)
    return {
      status: 'invalid-transaction',
      action: allMatch ? 'archive-metadata-and-load' : 'fail-closed',
      reason: allMatch
        ? 'Committed files are internally consistent; archive damaged transaction metadata before loading.'
        : 'Transaction metadata is damaged and committed files are inconsistent.',
    }
  }
  if (!transaction) {
    if (options.committedBoardRevisionsMatch) {
      return {
        status: 'normal',
        action: 'load',
        reason: 'Manifest board revisions match every committed board file.',
      }
    }
    if (boardRevisions.every((revision) => revision === manifestRevision)) {
      return { status: 'normal', action: 'load', reason: 'Manifest and all board revisions match.' }
    }
    if (options.allowLegacyBoardRevisions
      && boardRevisions.every((revision) => revision <= manifestRevision)) {
      return {
        status: 'legacy-pretransaction',
        action: 'load',
        reason: 'Pre-transaction project uses per-board revisions; it will be normalized on the next save.',
      }
    }
    return {
      status: 'inconsistent-without-transaction',
      action: 'fail-closed',
      reason: 'Board revisions do not match the manifest and no recovery transaction describes the mismatch.',
    }
  }
  const allBase = boardRevisions.every((revision) => revision <= transaction.baseRevision)
  const allTarget = boardRevisions.every((revision) => revision === transaction.targetRevision)
  const someTarget = boardRevisions.some((revision) => revision === transaction.targetRevision)
  const someOther = boardRevisions.some((revision) => revision > transaction.baseRevision && revision !== transaction.targetRevision)

  if (manifestRevision === transaction.targetRevision && allTarget && options.committedBoardRevisionsMatch !== false) {
    return {
      status: 'committed-residue',
      action: 'load-and-cleanup',
      reason: 'Manifest and boards committed; only transaction residue remains.',
    }
  }
  if (manifestRevision > transaction.targetRevision || manifestRevision < transaction.baseRevision || someOther) {
    return { status: 'manifest-ahead', action: 'fail-closed', reason: 'Revisions fall outside the transaction range.' }
  }
  if (manifestRevision === transaction.baseRevision && allBase) {
    if (options.committedBoardRevisionsMatch === false) {
      return { status: 'invalid-transaction', action: 'fail-closed', reason: 'Base board files do not match the committed manifest.' }
    }
    return {
      status: 'preparing-cleanable',
      action: 'cleanup-staging-and-load',
      reason: 'No formal board was replaced; staging can be discarded safely.',
    }
  }
  if (manifestRevision === transaction.baseRevision && allTarget) {
    return {
      status: 'all-boards-replaced',
      action: 'prompt-recovery',
      reason: 'All planned boards reached target revision, but manifest did not commit.',
    }
  }
  if (manifestRevision === transaction.baseRevision && someTarget) {
    return {
      status: 'partial-board-replacement',
      action: 'prompt-recovery',
      reason: 'Only part of the board set reached target revision; do not combine revisions.',
    }
  }
  if (manifestRevision > Math.min(...boardRevisions, manifestRevision)) {
    return { status: 'manifest-ahead', action: 'fail-closed', reason: 'Manifest committed ahead of one or more boards.' }
  }
  return { status: 'inconsistent-without-transaction', action: 'fail-closed', reason: 'Unrecognized recovery state.' }
}

export class ProjectRecoveryRequiredError extends Error {
  readonly decision: ProjectRecoveryDecision
  readonly transaction: ProjectSaveTransaction | null

  constructor(decision: ProjectRecoveryDecision, transaction: ProjectSaveTransaction | null) {
    super(`Project recovery required: ${decision.reason}`)
    this.name = 'ProjectRecoveryRequiredError'
    this.decision = decision
    this.transaction = transaction
  }
}

export class ProjectLockedError extends Error {
  readonly metadata: ProjectLockMetadata | null

  constructor(metadata: ProjectLockMetadata | null) {
    super(metadata
      ? `Project is locked by process ${metadata.pid}; confirm that owner is no longer running before breaking the lock.`
      : 'Project lock metadata is invalid; do not delete it automatically.')
    this.name = 'ProjectLockedError'
    this.metadata = metadata
  }
}
