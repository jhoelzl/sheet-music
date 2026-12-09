import { useCallback, useEffect, useRef, useState } from 'react'
import { saveEverythingOffline } from '../lib/offlineAll'
import { OFFLINE_DATA_CHANGED } from '../lib/offlineFetch'
import { ensureOfflineShell } from '../lib/serviceWorker'

const PREFERENCE_KEY = 'sm:auto-offline-sync'
const REFRESH_INTERVAL_MS = 5 * 60 * 1000
const CHANGE_DELAY_MS = 2000

type SyncStatus =
  | { phase: 'idle' }
  | { phase: 'checking' }
  | { phase: 'downloading'; done: number; total: number }
  | { phase: 'error'; message: string }

export function useAutomaticOfflineSync(userId: string | null) {
  const [enabled, setEnabledState] = useState(() => localStorage.getItem(PREFERENCE_KEY) === 'true')
  const [status, setStatus] = useState<SyncStatus>({ phase: 'idle' })
  const [retry, setRetry] = useState(0)
  const controllerRef = useRef<AbortController | null>(null)
  const cancel = useCallback(() => controllerRef.current?.abort(), [])
  const setEnabled = useCallback((value: boolean) => {
    localStorage.setItem(PREFERENCE_KEY, String(value))
    setEnabledState(value)
    if (!value) { cancel(); setStatus({ phase: 'idle' }) }
  }, [cancel])

  useEffect(() => {
    if (!enabled || !userId) return
    let active = true
    let running = false
    let rerun = false
    let delay: ReturnType<typeof setTimeout> | undefined
    const controller = new AbortController()
    controllerRef.current = controller

    const run = async () => {
      if (!active || document.visibilityState === 'hidden') return
      if (!navigator.onLine) { setStatus({ phase: 'idle' }); return }
      if (running) { rerun = true; return }
      running = true
      setStatus({ phase: 'checking' })
      try {
        await ensureOfflineShell()
        if (controller.signal.aborted) return
        const result = await saveEverythingOffline(userId, () => {}, {
          signal: controller.signal,
          onDownloadProgress: (done, total) => {
            if (active && total > 0) setStatus({ phase: 'downloading', done, total })
          },
        })
        if (active) setStatus(result.failed
          ? { phase: 'error', message: `${result.failed} file${result.failed === 1 ? '' : 's'} could not be downloaded.` }
          : { phase: 'idle' })
      } catch (error) {
        if (active && !controller.signal.aborted) {
          setStatus({ phase: 'error', message: error instanceof Error ? error.message : 'Offline update failed.' })
        }
      } finally {
        running = false
        if (active && rerun) { rerun = false; void run() }
      }
    }
    const schedule = () => {
      clearTimeout(delay)
      delay = setTimeout(() => { void run() }, CHANGE_DELAY_MS)
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void run()
    }
    window.addEventListener(OFFLINE_DATA_CHANGED, schedule)
    window.addEventListener('online', onVisibility)
    document.addEventListener('visibilitychange', onVisibility)
    const interval = setInterval(() => { void run() }, REFRESH_INTERVAL_MS)
    void run()
    return () => {
      active = false
      controller.abort()
      if (controllerRef.current === controller) controllerRef.current = null
      clearTimeout(delay)
      clearInterval(interval)
      window.removeEventListener(OFFLINE_DATA_CHANGED, schedule)
      window.removeEventListener('online', onVisibility)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [enabled, userId, retry])

  return { enabled, setEnabled, status, retry: () => setRetry((value) => value + 1), cancel }
}

export type AutomaticOfflineSync = ReturnType<typeof useAutomaticOfflineSync>
