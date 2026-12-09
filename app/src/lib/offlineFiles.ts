import { useCallback, useEffect, useState } from 'react'
import { offlineClearAll, offlineDelete, offlineGet, offlineKeys, offlinePut } from './offlineStore'

export type OfflinePin = { paths: string[]; bytes: number; savedAt: string }
type Pins = Record<string, OfflinePin>

const PINS_KEY = 'setlist-pins'
const OFFLINE_USER_KEY = 'sm:offline-user'
const changeListeners = new Set<() => void>()
const blobUrls = new Map<string, string>()

const changed = () => { for (const listener of changeListeners) listener() }

export const rememberOfflineUser = (userId: string): void => localStorage.setItem(OFFLINE_USER_KEY, userId)
export const rememberedOfflineUser = (): string | null => localStorage.getItem(OFFLINE_USER_KEY)

export async function getPins(): Promise<Pins> {
  try { return await offlineGet<Pins>('meta', PINS_KEY) ?? {} } catch { return {} }
}

/** A local URL for a score saved for offline use, or null when it is not stored. */
export async function offlineFileUrl(path: string): Promise<string | null> {
  const existing = blobUrls.get(path)
  if (existing) return existing
  try {
    const blob = await offlineGet<Blob>('files', path)
    if (!blob) return null
    const url = URL.createObjectURL(blob)
    blobUrls.set(path, url)
    return url
  } catch {
    return null
  }
}

function forgetBlobUrl(path: string) {
  const url = blobUrls.get(path)
  if (url) URL.revokeObjectURL(url)
  blobUrls.delete(path)
}

/**
 * Stores every score file of a setlist so it can be played without a connection.
 * Files that are already stored are kept; progress is reported as files complete.
 */
export async function saveSetlistOffline(
  setlistId: string,
  paths: string[],
  download: (path: string) => Promise<Blob | null>,
  onProgress: (done: number, total: number) => void,
): Promise<OfflinePin> {
  // Files that cannot be downloaded are skipped rather than failing the whole save.
  const unique = [...new Set(paths)]
  let bytes = 0
  let done = 0
  const stored: string[] = []
  onProgress(0, unique.length)
  for (const path of unique) {
    let blob = await offlineGet<Blob>('files', path)
    if (!blob) {
      blob = await download(path) ?? undefined
      if (blob) await offlinePut('files', path, blob)
    }
    if (blob) { bytes += blob.size; stored.push(path) }
    onProgress(++done, unique.length)
  }
  const pin: OfflinePin = { paths: stored, bytes, savedAt: new Date().toISOString() }
  await offlinePut('meta', PINS_KEY, { ...await getPins(), [setlistId]: pin })
  changed()
  return pin
}

export async function removeSetlistOffline(setlistId: string): Promise<void> {
  const pins = await getPins()
  const removed = pins[setlistId]
  if (!removed) return
  const { [setlistId]: _removed, ...rest } = pins
  await offlinePut('meta', PINS_KEY, rest)
  const stillNeeded = new Set(Object.values(rest).flatMap((pin) => pin.paths))
  for (const path of removed.paths) {
    if (stillNeeded.has(path)) continue
    forgetBlobUrl(path)
    await offlineDelete('files', path)
  }
  changed()
}

/** Remove all cached data, e.g. when a user signs out. */
export async function clearOfflineData(): Promise<void> {
  for (const path of [...blobUrls.keys()]) forgetBlobUrl(path)
  localStorage.removeItem(OFFLINE_USER_KEY)
  try { await offlineClearAll() } catch { /* nothing stored */ }
  changed()
}

/** Which setlists are saved offline, and which score files are available. */
export function useOfflinePins(): { pins: Pins; stored: Set<string> } {
  const [state, setState] = useState<{ pins: Pins; stored: Set<string> }>({ pins: {}, stored: new Set() })
  const refresh = useCallback(async () => {
    try {
      const [pins, keys] = await Promise.all([getPins(), offlineKeys('files')])
      setState({ pins, stored: new Set(keys) })
    } catch {
      setState({ pins: {}, stored: new Set() })
    }
  }, [])
  useEffect(() => {
    void refresh()
    changeListeners.add(refresh)
    return () => { changeListeners.delete(refresh) }
  }, [refresh])
  return state
}
