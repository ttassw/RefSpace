import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  areCanvasPerformanceDiagnosticsEnabled,
  refreshCanvasPerformanceDiagnosticsEnabled,
} from './canvasPerformanceDiagnostics'

describe('canvas performance diagnostic flags', () => {
  beforeEach(() => {
    window.localStorage.clear()
    refreshCanvasPerformanceDiagnosticsEnabled()
  })

  it('does not read localStorage again on the drag-frame hot path', () => {
    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem')

    refreshCanvasPerformanceDiagnosticsEnabled()
    const readsAfterRefresh = getItemSpy.mock.calls.length

    expect(areCanvasPerformanceDiagnosticsEnabled()).toBe(false)
    expect(areCanvasPerformanceDiagnosticsEnabled()).toBe(false)
    expect(getItemSpy).toHaveBeenCalledTimes(readsAfterRefresh)
  })

  it('picks up a changed diagnostic flag when explicitly refreshed', () => {
    window.localStorage.setItem('role-flow:verify-drag-renders', '1')

    expect(refreshCanvasPerformanceDiagnosticsEnabled()).toBe(true)
    expect(areCanvasPerformanceDiagnosticsEnabled()).toBe(true)
  })
})
