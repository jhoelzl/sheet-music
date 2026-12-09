import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { offlineAwareFetch, OFFLINE_WRITE_MESSAGE } from './offlineFetch'
import { getPins, offlineFileUrl, removeSetlistOffline, saveSetlistOffline } from './offlineFiles'
import { offlineGet } from './offlineStore'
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
})
