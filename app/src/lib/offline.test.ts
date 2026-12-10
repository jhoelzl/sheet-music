import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { offlineAwareFetch, OFFLINE_WRITE_MESSAGE, OFFLINE_REFRESH_HEADER } from './offlineFetch'
import { getPins, offlineFileUrl, removeSetlistOffline, saveSetlistOffline } from './offlineFiles'
import { offlineDelete, offlineGet, offlinePut } from './offlineStore'
import { reportNetworkResult } from './connectivity'

const url = 'https://x.supabase.co/rest/v1/sm_pieces?select=*'

describe('offlineAwareFetch', () => {
  beforeEach(() => { reportNetworkResult(true) })
  afterEach(() => { vi.unstubAllGlobals(); reportNetworkResult(true) })

  it('serves cached reads when the network fails and rejects offline writes', async () => {
    const online = vi.fn().mockResolvedValue(new Response('[{"id":1}]', { headers: { 'content-type': 'application/json' } }))
    vi.stubGlobal('fetch', online)
    expect(await (await offlineAwareFetch(url)).json()).toEqual([{ id: 1 }])
    await vi.waitFor(async () => expect(await offlineGet('api', `${url}|`)).toBeTruthy())

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    expect(await (await offlineAwareFetch(url)).json()).toEqual([{ id: 1 }])
    await expect(offlineAwareFetch('https://x.supabase.co/rest/v1/sm_pieces', { method: 'POST' })).rejects.toThrow(OFFLINE_WRITE_MESSAGE)
  })

  it('still fails for uncached reads', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(offlineAwareFetch('https://x.supabase.co/rest/v1/other')).rejects.toThrow()
  })

  it('requires a network response for a refresh instead of reporting stale cached data', async () => {
    await offlinePut('api', `${url}|`, { body: '[]', contentType: 'application/json', contentRange: null })
    const network = vi.fn().mockRejectedValue(new TypeError('Network unavailable'))
    vi.stubGlobal('fetch', network)
    await expect(offlineAwareFetch(url, { headers: { [OFFLINE_REFRESH_HEADER]: '1' } })).rejects.toThrow('Network unavailable')
    expect(new Headers(network.mock.calls[0][1].headers).has(OFFLINE_REFRESH_HEADER)).toBe(false)
  })

  it('finishes caching fresh data before a refresh succeeds', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('[{"id":2}]', { headers: { 'content-type': 'application/json' } })))
    await offlineAwareFetch(url, { headers: { [OFFLINE_REFRESH_HEADER]: '1' } })
    expect(await offlineGet('api', `${url}|`)).toMatchObject({ body: '[{"id":2}]' })
  })

  it('does not cache a refresh whose response is cancelled while being read', async () => {
    await offlineDelete('api', `${url}|`)
    let stream!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({ start(controller) { stream = controller } })
    const fetchMock = vi.fn().mockResolvedValue(new Response(body))
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()
    const request = offlineAwareFetch(url, { headers: { [OFFLINE_REFRESH_HEADER]: '1' }, signal: controller.signal })
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled())
    controller.abort()
    stream.enqueue(new TextEncoder().encode('private data'))
    stream.close()
    await expect(request).rejects.toMatchObject({ name: 'AbortError' })
    expect(await offlineGet('api', `${url}|`)).toBeUndefined()
  })
})

describe('setlist offline copies', () => {
  it('stores files, shares them between setlists and removes unreferenced ones', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    const download = vi.fn(async (path: string) => new Blob([path]))
    await saveSetlistOffline('a', ['p1', 'p2', 'p1'], download, () => undefined)
    await saveSetlistOffline('b', ['p2'], download, () => undefined)
    expect(download).toHaveBeenCalledTimes(2)
    expect((await getPins()).a.paths).toEqual(['p1', 'p2'])
    expect(await offlineFileUrl('p1')).toBe('blob:x')

    await removeSetlistOffline('a')
    expect(await offlineGet('files', 'p1')).toBeUndefined()
    expect(await offlineGet('files', 'p2')).toBeTruthy()
  })
})

describe('saveSetlistOffline', () => {
  it('skips files that cannot be downloaded', async () => {
    const pin = await saveSetlistOffline('c', ['ok', 'bad'], async (path) => path === 'bad' ? null : new Blob(['x']), () => undefined)
    expect(pin.paths).toEqual(['ok'])
  })

  it('reports only missing files in download progress', async () => {
    await offlinePut('files', 'already-saved', new Blob(['saved']))
    const progress = vi.fn()
    const download = vi.fn(async () => new Blob(['new']))
    await saveSetlistOffline('progress', ['already-saved', 'new-file'], download, () => {}, { onDownloadProgress: progress })
    expect(download).toHaveBeenCalledTimes(1)
    expect(progress.mock.calls).toEqual([[0, 1], [1, 1]])
    await removeSetlistOffline('progress')
  })

  it('retains shared files when another offline copy is removed during a save', async () => {
    await saveSetlistOffline('old-pin', ['shared'], async () => new Blob(['shared']), () => {})
    let release!: () => void
    let started!: () => void
    const waiting = new Promise<void>((resolve) => { release = resolve })
    const downloading = new Promise<void>((resolve) => { started = resolve })
    const save = saveSetlistOffline('new-pin', ['shared', 'slow'], async () => {
      started()
      await waiting
      return new Blob(['slow'])
    }, () => {})
    await downloading
    const remove = removeSetlistOffline('old-pin')
    release()
    await Promise.all([save, remove])
    expect(await offlineGet('files', 'shared')).toBeTruthy()
    expect((await getPins())['new-pin'].paths).toEqual(['shared', 'slow'])
    await removeSetlistOffline('new-pin')
  })
})
