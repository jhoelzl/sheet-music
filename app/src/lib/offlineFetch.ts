import { isOffline, reportNetworkResult } from './connectivity'
import { offlineGet, offlinePut } from './offlineStore'

const READ_TIMEOUT_MS = 6000
export const OFFLINE_WRITE_MESSAGE = 'You are offline. Changes cannot be saved until you are back online.'

type CachedResponse = { body: string; contentType: string | null; contentRange: string | null }

const requestUrl = (input: RequestInfo | URL): string => input instanceof Request ? input.url : String(input)
const requestMethod = (input: RequestInfo | URL, init?: RequestInit): string => (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
const isDataRequest = (url: string) => url.includes('/rest/v1/')
const isStorageOrDataWrite = (url: string) => isDataRequest(url) || url.includes('/storage/v1/')
export const OFFLINE_DATA_CHANGED = 'sm:offline-data-changed'
export const OFFLINE_REFRESH_HEADER = 'x-sheet-music-offline-refresh'

function cacheKey(input: RequestInfo | URL, init: RequestInit | undefined, url: string): string {
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
  return `${url}|${headers.get('accept') ?? ''}`
}

const fromCache = (cached: CachedResponse): Response => {
  const headers = new Headers()
  if (cached.contentType) headers.set('Content-Type', cached.contentType)
  if (cached.contentRange) headers.set('Content-Range', cached.contentRange)
  return new Response(cached.body, { status: 200, headers })
}

async function readCache(key: string): Promise<CachedResponse | undefined> {
  try { return await offlineGet<CachedResponse>('api', key) } catch { return undefined }
}

async function saveCache(key: string, response: Response, signal?: AbortSignal | null): Promise<void> {
  const body = await response.text()
  if (signal?.aborted) throw new DOMException('Offline update cancelled.', 'AbortError')
  await offlinePut('api', key, {
    body,
    contentType: response.headers.get('content-type'),
    contentRange: response.headers.get('content-range'),
  } satisfies CachedResponse)
}

async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit | undefined, timeoutMs: number): Promise<Response> {
  const controller = new AbortController()
  const outer = init?.signal
  const abortOuter = () => controller.abort(outer?.reason)
  if (outer?.aborted) abortOuter()
  else outer?.addEventListener('abort', abortOuter, { once: true })
  const timer = setTimeout(() => controller.abort(new TypeError('Request timed out')), timeoutMs)
  try {
    return await fetch(input, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
    outer?.removeEventListener('abort', abortOuter)
  }
}

const isNetworkFailure = (error: unknown, init?: RequestInit): boolean =>
  error instanceof TypeError || (error instanceof DOMException && error.name === 'AbortError' && !init?.signal?.aborted)

/**
 * `fetch` for the Supabase client. Reads are network-first and remembered, so the library
 * and setlists stay readable without a connection. Writes fail immediately when offline.
 */
export async function offlineAwareFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = requestUrl(input)
  const method = requestMethod(input, init)
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
  const refresh = headers.has(OFFLINE_REFRESH_HEADER)
  if (refresh) {
    headers.delete(OFFLINE_REFRESH_HEADER)
    init = { ...init, headers }
  }

  if (method !== 'GET' || !isDataRequest(url)) {
    if (method !== 'GET' && isStorageOrDataWrite(url) && isOffline()) throw new TypeError(OFFLINE_WRITE_MESSAGE)
    try {
      const response = await fetch(input, init)
      reportNetworkResult(true)
      if (response.ok && method !== 'GET' && isDataRequest(url)) window.dispatchEvent(new Event(OFFLINE_DATA_CHANGED))
      return response
    } catch (error) {
      if (isNetworkFailure(error, init)) reportNetworkResult(false)
      throw error
    }
  }

  const key = cacheKey(input, init, url)
  const cached = await readCache(key)
  if (cached && isOffline() && !refresh) {
    // The connection may be back even if the last request failed, so try quickly first.
    try {
      const response = await fetchWithTimeout(input, init, 1500)
      reportNetworkResult(true)
      if (response.ok) void saveCache(key, response.clone()).catch((error: unknown) => console.warn('Could not cache offline data', error))
      return response
    } catch (error) {
      if (!isNetworkFailure(error, init)) throw error
      reportNetworkResult(false)
      return fromCache(cached)
    }
  }
  try {
    const response = await fetchWithTimeout(input, init, cached ? READ_TIMEOUT_MS : 60000)
    reportNetworkResult(true)
    if (response.ok) {
      if (refresh) await saveCache(key, response.clone(), init?.signal)
      else void saveCache(key, response.clone()).catch((error: unknown) => console.warn('Could not cache offline data', error))
    }
    return response
  } catch (error) {
    if (!isNetworkFailure(error, init)) throw error
    reportNetworkResult(false)
    if (cached && !refresh) return fromCache(cached)
    throw error
  }
}
