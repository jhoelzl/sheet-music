import { afterEach, describe, expect, it, vi } from 'vitest'
import { backingTrackLabel, detectLinkType, fetchLinkTitle, groupPieceLinks, isBackingTrack, linkLabel, safeUrl, sortPieceLinks } from './links'
import type { PieceLink } from '../supabase'

afterEach(() => vi.unstubAllGlobals())

describe('backing track links', () => {
  it('detects titles and honors owner overrides', () => {
    const links: PieceLink[] = [
      { type: 'spotify', url: 'https://spotify.com/one', title: 'Backing Track 120 BPM' },
      { type: 'youtube', url: 'https://youtu.be/one', title: 'backing track 180 bpm, C, Gypsy' },
      { type: 'youtube', url: 'https://youtu.be/two', title: 'Solo', kind: 'backing' },
      { type: 'youtube', url: 'https://youtu.be/three', title: 'Backing Track', kind: 'recording' },
    ]
    expect(groupPieceLinks(links)).toEqual({ listen: [links[3]], backing: [links[0], links[1], links[2]] })
    expect(isBackingTrack({ type: 'youtube', url: 'https://youtu.be/four' })).toBe(false)
    expect(backingTrackLabel(links[1], links)).toBe('180 bpm · C · Gypsy')
    expect(backingTrackLabel(links[2], links)).toBe('Solo')
    expect(backingTrackLabel(links[0], links)).toBe('120 BPM')
    expect(backingTrackLabel(links[3], links)).toBe('Backing Track')
    const untimed: PieceLink = { type: 'youtube', url: 'https://youtu.be/five', title: 'Backing Track in C, Gypsy' }
    expect(backingTrackLabel(untimed, [untimed])).toBe('Backing Track in C, Gypsy')
  })

  it('sorts backing tracks by numeric BPM then display title, with untimed links last', () => {
    const links: PieceLink[] = [
      { type: 'youtube', url: 'https://youtu.be/1', title: 'Backing Track 150 bpm, F, Gypsy' },
      { type: 'youtube', url: 'https://youtu.be/2', title: 'Backing Track 190 bpm, F, Gypsy' },
      { type: 'youtube', url: 'https://youtu.be/3', title: 'Backing Track 150 bpm, F' },
      { type: 'spotify', url: 'https://spotify.com/4', title: 'Backing Track 90 BPM' },
      { type: 'youtube', url: 'https://youtu.be/5', title: 'Backing Track in C' },
      { type: 'spotify', url: 'https://spotify.com/6', title: 'Backing Track in D' },
      { type: 'youtube', url: 'https://youtu.be/7', title: 'Recording' },
    ]
    expect(groupPieceLinks(links)).toEqual({ listen: [links[6]], backing: [links[3], links[2], links[0], links[1], links[4], links[5]] })
    expect(links[0].url).toBe('https://youtu.be/1')
  })
})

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
