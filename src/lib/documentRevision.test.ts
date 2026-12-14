import { describe, expect, it } from 'vitest'
import { createDocumentRevisionTracker, createPersistenceRevisionPlan } from './documentRevision'

describe('document revision tracker', () => {
  it('increments for text/data edits and asset references', () => {
    const tracker = createDocumentRevisionTracker()

    expect(tracker.markDocumentChanged('node-data')).toBe(1)
    expect(tracker.markDocumentChanged('asset-reference')).toBe(2)
    expect(tracker.snapshot().currentRevision).toBe(2)
  })

  it('does not increment for drag frames, selection, or bridge state', () => {
    const tracker = createDocumentRevisionTracker()

    tracker.markNonDocumentChange('selection')
    tracker.markNonDocumentChange('drag-frame')
    tracker.markNonDocumentChange('bridge-status')

    expect(tracker.currentRevision).toBe(0)
  })

  it('increments once for a completed drag', () => {
    const tracker = createDocumentRevisionTracker()

    tracker.markNonDocumentChange('drag-frame')
    tracker.markNonDocumentChange('drag-frame')
    tracker.markDocumentChanged('node-drag-end')

    expect(tracker.currentRevision).toBe(1)
  })

  it('separates recovery persistence from project persistence', () => {
    const tracker = createDocumentRevisionTracker()
    const revision = tracker.markDocumentChanged('node-data')

    tracker.markRecoveryPersisted(revision)

    expect(tracker.lastRecoveryRevision).toBe(1)
    expect(tracker.lastPersistedRevision).toBe(0)
    expect(tracker.isDirty()).toBe(true)
  })

  it('only clears dirty for the current saved revision', () => {
    const tracker = createDocumentRevisionTracker()
    const revisionOne = tracker.markDocumentChanged('node-data')

    tracker.beginSave()
    tracker.markDocumentChanged('edge-add')

    expect(tracker.markPersisted(revisionOne)).toBe(false)
    expect(tracker.isDirty()).toBe(true)
    expect(tracker.markPersisted(tracker.currentRevision)).toBe(true)
    expect(tracker.isDirty()).toBe(false)
  })

  it('advances disk revision once regardless of the number of in-memory edits', () => {
    const requestRevisionAfterManyEdits = 71
    const plan = createPersistenceRevisionPlan(64)

    expect(requestRevisionAfterManyEdits).toBeGreaterThan(plan.targetRevision)
    expect(plan).toEqual({ expectedPreviousRevision: 64, targetRevision: 65 })
    expect(createPersistenceRevisionPlan(64, true)).toEqual({
      expectedPreviousRevision: 0,
      targetRevision: 1,
    })
  })
})
