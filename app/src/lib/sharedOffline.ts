import { offlineGet, offlinePut } from './offlineStore'

/** Offline copies of a shared setlist and its scores, keyed by share token. */
const listKey = (token: string) => `shared-setlist:${token}`
const fileKey = (token: string, path: string) => `shared-file:${token}:${path}`

export async function saveSharedList<T>(token: string, list: T): Promise<void> {
  try { await offlinePut('api', listKey(token), { list, savedAt: new Date().toISOString() }) } catch { /* storage is best effort */ }
}

export async function loadSharedList<T>(token: string): Promise<{ list: T; savedAt: string } | null> {
  try { return await offlineGet<{ list: T; savedAt: string }>('api', listKey(token)) ?? null } catch { return null }
}

export async function saveSharedFile(token: string, path: string, blob: Blob): Promise<void> {
  try { await offlinePut('api', fileKey(token, path), blob) } catch { /* storage is best effort */ }
}

export async function loadSharedFile(token: string, path: string): Promise<Blob | null> {
  try { return await offlineGet<Blob>('api', fileKey(token, path)) ?? null } catch { return null }
}

/** True when a failed request means the device cannot reach the server, not that the server refused it. */
export const isConnectionFailure = (message: string): boolean =>
  (typeof navigator !== 'undefined' && navigator.onLine === false) || /fetch|network|timed out|offline|connection/i.test(message)
