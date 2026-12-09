import { useSyncExternalStore } from 'react'

const listeners = new Set<() => void>()
let networkFailed = false

const browserOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false

/** True when the browser reports no connection or the last network request failed. */
export const isOffline = (): boolean => browserOffline() || networkFailed

function notify() { for (const listener of listeners) listener() }

export function reportNetworkResult(ok: boolean): void {
  if (networkFailed === !ok) return
  networkFailed = !ok
  notify()
}

function subscribe(listener: () => void): () => void {
  if (!listeners.size) {
    window.addEventListener('online', onBrowserChange)
    window.addEventListener('offline', onBrowserChange)
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (!listeners.size) {
      window.removeEventListener('online', onBrowserChange)
      window.removeEventListener('offline', onBrowserChange)
    }
  }
}

function onBrowserChange() {
  // Coming back online clears a stale failure; the next request re-detects real outages.
  if (!browserOffline()) networkFailed = false
  notify()
}

export const useOffline = (): boolean => useSyncExternalStore(subscribe, isOffline, () => false)
