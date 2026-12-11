import { afterEach, describe, expect, it, vi } from 'vitest'
import { detectLinkType, fetchLinkTitle, linkLabel, safeUrl, sortPieceLinks } from './links'
import type { PieceLink } from '../supabase'

afterEach(() => vi.unstubAllGlobals())

describe('link titles', () => {
  it('fetches a title from the provider and prefers a saved title for display', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ title: '  Live version  ' }) })
    vi.stubGlobal('fetch', fetch)
    const link: PieceLink = { type: 'youtube', url: 'https://youtu.be/123', title: 'My version' }
    expect(await fetchLinkTitle(link)).toBe('Live version')
    expect(String(fetch.mock.calls[0][0])).toContain('https://www.youtube.com/oembed?')
    expect(linkLabel(link, [link])).toBe('My version')
    const spotify: PieceLink = { type: 'spotify', url: 'https://open.spotify.com/track/1' }
    await fetchLinkTitle(spotify)
    expect(String(fetch.mock.calls[1][0])).toContain('https://open.spotify.com/oembed?')
  })

  it('rejects invalid providers and missing or failed titles', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: false, status: 404 })
    vi.stubGlobal('fetch', fetch)
    await expect(fetchLinkTitle({ type: 'youtube', url: 'https://example.com' })).rejects.toThrow()
    expect(fetch).not.toHaveBeenCalled()
    const link: PieceLink = { type: 'spotify', url: 'https://open.spotify.com/track/1' }
    await expect(fetchLinkTitle(link)).rejects.toThrow('HTTP 404')
    fetch.mockResolvedValue({ ok: true, json: async () => ({ title: ' ' }) })
    await expect(fetchLinkTitle(link)).rejects.toThrow('did not return a title')
  })
})

describe('sortPieceLinks', () => {
  it('groups YouTube before Spotify without changing the order within groups or mutating the input', () => {
    const links: PieceLink[] = [
      { type: 'other', url: 'https://example.com' },
      { type: 'spotify', url: 'https://spotify.com/1' },
      { type: 'youtube', url: 'https://youtube.com/1' },
      { type: 'instagram', url: 'https://instagram.com/1' },
      { type: 'spotify', url: 'https://spotify.com/2' },
      { type: 'youtube', url: 'https://youtube.com/2' },
    ]
    expect(sortPieceLinks(links)).toEqual([links[2], links[5], links[1], links[4], links[0], links[3]])
    expect(links.map((link) => link.type)).toEqual(['other', 'spotify', 'youtube', 'instagram', 'spotify', 'youtube'])
    expect(sortPieceLinks([])).toEqual([])
  })
})

describe('safeUrl', () => {
  it('adds HTTPS to bare hosts and preserves valid HTTP(S) URLs', () => {
    expect(safeUrl('youtube.com/watch?v=123')).toBe('https://youtube.com/watch?v=123')
    expect(safeUrl('http://example.com')).toBe('http://example.com/')
  })

  it('rejects empty and non-web URLs', () => {
    expect(safeUrl('  ')).toBeNull()
    expect(safeUrl('javascript:alert(1)')).toBeNull()
    expect(safeUrl('data:text/html,unsafe')).toBeNull()
  })
})

describe('detectLinkType', () => {
  it('recognizes supported providers and avoids matching unrelated subdomains', () => {
    expect(detectLinkType('https://youtu.be/abc')).toBe('youtube')
    expect(detectLinkType('https://open.spotify.com/track/abc')).toBe('spotify')
    expect(detectLinkType('https://instagram.com/p/abc')).toBe('instagram')
    expect(detectLinkType('https://youtube.com.attacker.example/')).toBe('other')
  })
})
