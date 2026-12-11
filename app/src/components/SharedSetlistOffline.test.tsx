import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SharedSetlistPage } from './SharedSetlistPage'

const { rpc, download, store } = vi.hoisted(() => ({ rpc: vi.fn(), download: vi.fn(), store: new Map<string, unknown>() }))
vi.mock('../supabase', () => ({
  sharedStorageClient: () => ({ rpc, storage: { from: () => ({ download }) } }),
}))
vi.mock('../lib/offlineStore', () => ({
  offlineGet: async (_: string, key: string) => store.get(key),
  offlinePut: async (_: string, key: string, value: unknown) => { store.set(key, value) },
}))

const list = { name: 'Gig', archived: false, entries: [{ id: 'a', title: 'Tune', comment: null, score_path: 'u/tune.pdf', composers: ['Composer'],
  links: [{ type: 'spotify', url: 'https://open.spotify.com/track/1' }] }] }

describe('shared setlist offline', () => {
  beforeEach(() => { store.clear(); rpc.mockReset(); download.mockReset() })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it('caches automatically discovered titles for offline shared views', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ title: 'Recording title' }) }))
    rpc.mockResolvedValueOnce({ data: list, error: null })
    const first = render(<SharedSetlistPage token="t" />)
    expect(await screen.findByRole('link', { name: 'Recording title' })).toBeTruthy()
    await vi.waitFor(() => expect(store.get('shared-link-title:t:https://open.spotify.com/track/1')).toBe('Recording title'))
    first.unmount()
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'Failed to fetch' } })
    render(<SharedSetlistPage token="t" />)
    expect(await screen.findByRole('link', { name: 'Recording title' })).toBeTruthy()
  })

  it('saves the list and scores, then shows the saved copy when the connection fails', async () => {
    rpc.mockResolvedValueOnce({ data: list, error: null })
    download.mockResolvedValue({ data: new Blob(['pdf']), error: null })
    const first = render(<SharedSetlistPage token="t" />)
    await screen.findByRole('heading', { name: 'Gig' })
    await vi.waitFor(() => expect(store.has('shared-file:t:u/tune.pdf')).toBe(true))
    first.unmount()

    rpc.mockResolvedValueOnce({ data: null, error: { message: 'TypeError: Failed to fetch' } })
    render(<SharedSetlistPage token="t" />)
    await screen.findByRole('heading', { name: 'Gig' })
    expect(await screen.findByRole('status')).toHaveProperty('textContent', expect.stringContaining('Offline'))
    expect(screen.getByText('Tune')).toBeTruthy()
    expect(screen.getByText('Composer')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Spotify' }).getAttribute('href')).toBe('https://open.spotify.com/track/1')
  })

  it('still reports a revoked link instead of showing a saved copy', async () => {
    store.set('shared-setlist:t', { list, savedAt: '2026-01-01T00:00:00Z' })
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'Link revoked' } })
    render(<SharedSetlistPage token="t" />)
    expect((await screen.findByRole('alert')).textContent).toContain('Link revoked')
  })
})
