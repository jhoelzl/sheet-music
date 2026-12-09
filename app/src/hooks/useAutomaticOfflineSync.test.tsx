import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OFFLINE_DATA_CHANGED } from '../lib/offlineFetch'
import { useAutomaticOfflineSync } from './useAutomaticOfflineSync'

const mocks = vi.hoisted(() => ({ save: vi.fn(), shell: vi.fn() }))
vi.mock('../lib/offlineAll', () => ({ saveEverythingOffline: mocks.save }))
vi.mock('../lib/serviceWorker', () => ({ ensureOfflineShell: mocks.shell }))

describe('automatic offline sync', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    mocks.shell.mockResolvedValue(undefined)
    mocks.save.mockResolvedValue({ failed: 0 })
  })
  afterEach(() => {
    cleanup()
    localStorage.clear()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.clearAllMocks()
  })

  it('is off by default, persists per device, and starts when enabled', async () => {
    const { result, unmount } = renderHook(() => useAutomaticOfflineSync('user'))
    expect(result.current.enabled).toBe(false)
    expect(mocks.save).not.toHaveBeenCalled()
    act(() => result.current.setEnabled(true))
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1))
    expect(localStorage.getItem('sm:auto-offline-sync')).toBe('true')
    unmount()
    const reopened = renderHook(() => useAutomaticOfflineSync('user'))
    expect(reopened.result.current.enabled).toBe(true)
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2))
  })

  it('reports remaining downloads and stops updates when disabled', async () => {
    let finish!: (value: { failed: number }) => void
    let signal: AbortSignal | undefined
    mocks.save.mockImplementation((_user, _progress, options) => {
      signal = options.signal
      options.onDownloadProgress(1, 3)
      return new Promise((resolve) => { finish = resolve })
    })
    localStorage.setItem('sm:auto-offline-sync', 'true')
    const { result } = renderHook(() => useAutomaticOfflineSync('user'))
    await waitFor(() => expect(result.current.status).toEqual({ phase: 'downloading', done: 1, total: 3 }))
    act(() => result.current.setEnabled(false))
    expect(signal?.aborted).toBe(true)
    await act(async () => { finish({ failed: 0 }) })
    expect(result.current.status.phase).toBe('idle')
  })

  it('rechecks after reconnect and displays partial failures', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockRestore()
    let online = false
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
    mocks.save.mockResolvedValue({ failed: 2 })
    localStorage.setItem('sm:auto-offline-sync', 'true')
    const { result } = renderHook(() => useAutomaticOfflineSync('user'))
    expect(mocks.save).not.toHaveBeenCalled()
    online = true
    act(() => window.dispatchEvent(new Event('online')))
    await waitFor(() => expect(result.current.status).toEqual({ phase: 'error', message: '2 files could not be downloaded.' }))
  })

  it('rechecks after a successful library change', async () => {
    localStorage.setItem('sm:auto-offline-sync', 'true')
    renderHook(() => useAutomaticOfflineSync('user'))
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1))
    vi.useFakeTimers()
    act(() => window.dispatchEvent(new Event(OFFLINE_DATA_CHANGED)))
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(mocks.save).toHaveBeenCalledTimes(2)
  })
})
