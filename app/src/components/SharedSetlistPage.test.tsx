import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SharedSetlistPage } from './SharedSetlistPage'
import { SetlistSharing } from './SetlistSharing'

const { rpc, download, exportFile } = vi.hoisted(() => ({ rpc: vi.fn(), download: vi.fn(), exportFile: vi.fn() }))
vi.mock('../supabase', () => ({
  supabase: { rpc },
  sharedStorageClient: () => ({ rpc, storage: { from: () => ({ download }) } }),
}))
vi.mock('../lib/exportFile', () => ({ exportFile }))

describe('shared setlist', () => {
  beforeEach(() => {
    rpc.mockReset()
    download.mockReset()
    exportFile.mockReset()
    rpc.mockImplementation(async (name: string) => name === 'sm_shared_setlist'
      ? { data: { name: 'Gig', archived: false, entries: [{ id: 'a', title: 'Tune', comment: null }, { id: 'b', title: 'Break', comment: null }] }, error: null }
      : { data: null, error: null })
  })
  afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

  it('offers signed-in visitors a compact way back to their library', async () => {
    const onBackToLibrary = vi.fn()
    const user = userEvent.setup()
    render(<SharedSetlistPage token="secret" onBackToLibrary={onBackToLibrary} />)
    expect(await screen.findByRole('heading', { name: 'Gig', level: 1 })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Library' }))
    expect(onBackToLibrary).toHaveBeenCalledOnce()
  })

  it('lets a recipient reorder, edit comments and add placeholders', async () => {
    const user = userEvent.setup()
    render(<SharedSetlistPage token="secret" />)
    await screen.findByRole('heading', { name: 'Gig' })
    expect(screen.queryByRole('button', { name: 'Back to my library' })).toBeNull()
    expect(screen.queryByText(/scores are not included/i)).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Move Break up' }))
    expect(rpc).toHaveBeenCalledWith('sm_shared_setlist_edit', { share_token: 'secret', action: 'swap', entry_id: 'b', other_id: 'a' })
    await user.click(await screen.findByRole('button', { name: 'Add comment for Tune' }))
    await user.type(screen.getByRole('textbox', { name: 'Comment for Tune' }), 'Quiet intro')
    await user.tab()
    expect(rpc).toHaveBeenCalledWith('sm_shared_setlist_edit', { share_token: 'secret', action: 'comment', entry_id: 'a', value: 'Quiet intro' })
    await user.type(screen.getByRole('textbox', { name: 'Placeholder' }), 'Encore')
    await user.click(screen.getByRole('button', { name: 'Add placeholder' }))
    expect(rpc).toHaveBeenCalledWith('sm_shared_setlist_edit', { share_token: 'secret', action: 'placeholder', value: 'Encore' })
    expect(screen.queryByText(/score\.pdf/i)).toBeNull()
  })

  it('surfaces revoked link errors', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Link revoked' } })
    render(<SharedSetlistPage token="old" />)
    expect((await screen.findByRole('alert')).textContent).toContain('Link revoked')
  })

  it('displays the returned score key and omits it when unavailable', async () => {
    rpc.mockResolvedValue({ data: { name: 'Gig', archived: false, entries: [
      { id: 'a', title: 'Tune', comment: null, musical_key: 'G major' },
      { id: 'b', title: 'Break', comment: null, musical_key: null },
    ] }, error: null })
    const props = { token: 'secret', onClose: () => {} }
    render(<SharedSetlistPage {...props} />)
    const entries = await screen.findAllByRole('listitem')
    expect(within(entries[0]).getByText('G major')).toBeTruthy()
    expect(within(entries[1]).queryByText('G major')).toBeNull()
  })

  it('shows all composers for a tune and uses icon-only actions with accessible names', async () => {
    rpc.mockImplementation(async (name: string) => name === 'sm_shared_setlist'
      ? { data: { name: 'Gig', archived: false, entries: [
        { id: 'a', title: 'Tune', comment: null, is_placeholder: false, score_path: 'private/score.pdf',
          composers: ['First Composer', 'Second Composer'] },
        { id: 'b', title: 'Break', comment: null, is_placeholder: true, score_path: null, composers: [] },
      ] }, error: null }
      : { data: null, error: null })
    download.mockResolvedValue({ data: new Blob(['%PDF']), error: null })
    render(<SharedSetlistPage token="secret" />)
    const composerNames = await screen.findByText('First Composer, Second Composer')
    const row = composerNames.closest('li')!
    const downloadButton = within(row).getByRole('button', { name: 'Download score for Tune' })
    const removeButton = within(row).getByRole('button', { name: 'Remove Tune' })
    expect(downloadButton.textContent).toBe('')
    expect(downloadButton.querySelector('svg')).toBeTruthy()
    expect(removeButton.textContent).toBe('')
    expect(removeButton.querySelector('svg')).toBeTruthy()
    expect(within(screen.getByText('Break').closest('li')!).queryByText(/Composer/)).toBeNull()
  })

  it('shows safe links for the corresponding tune, including multiple links of one type', async () => {
    const user = userEvent.setup()
    rpc.mockImplementation(async (name: string) => name === 'sm_shared_setlist'
      ? { data: { name: 'Gig', archived: false, entries: [
        { id: 'a', title: 'Tune', comment: null, is_placeholder: false, score_path: null, links: [
          { type: 'youtube', url: 'https://youtu.be/abcdefghijk' },
          { type: 'spotify', url: 'https://open.spotify.com/track/1' },
          { type: 'youtube', url: 'https://youtube.com/watch?v=abcdefghijk' },
          { type: 'other', url: 'https://example.com/song' },
          { type: 'other', url: 'javascript:alert(1)' },
        ] },
        { id: 'b', title: 'Break', comment: null, is_placeholder: true, links: [] },
      ] }, error: null }
      : { data: null, error: null })
    render(<SharedSetlistPage token="secret" />)
    const toggle = await screen.findByText('4 links')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('link', { name: 'YouTube 1' })).toBeNull()
    await user.click(toggle)
    const links = await screen.findByLabelText('Links for Tune')
    expect(within(links).getByRole('link', { name: 'YouTube 1' }).getAttribute('href')).toBe('https://youtu.be/abcdefghijk')
    expect(within(links).getByRole('link', { name: 'YouTube 2' })).toBeTruthy()
    const spotify = within(links).getByRole('link', { name: 'Spotify' })
    expect(spotify.getAttribute('href')).toBe('https://open.spotify.com/track/1')
    expect(spotify.getAttribute('rel')).toBe('noopener noreferrer')
    expect(within(links).getByRole('link', { name: 'example.com' })).toBeTruthy()
    expect(within(links).getAllByRole('link')).toHaveLength(4)
    expect(within(links).getAllByRole('link').map((link) => link.textContent)).toEqual(['YouTube 1', 'YouTube 2', 'Spotify', 'example.com'])
    expect(screen.queryByLabelText('Links for Break')).toBeNull()
    await user.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('link', { name: 'YouTube 1' })).toBeNull()
  })

  it('displays saved link titles on the shared setlist', async () => {
    const user = userEvent.setup()
    rpc.mockResolvedValue({ data: { name: 'Gig', archived: false, entries: [{
      id: 'a', title: 'Tune', comment: null,
      links: [{ type: 'spotify', url: 'https://open.spotify.com/track/1', title: 'My favourite recording' }],
    }] }, error: null })
    render(<SharedSetlistPage token="secret" />)
    await user.click(await screen.findByText('1 link'))
    expect((await screen.findByRole('link', { name: 'My favourite recording' })).getAttribute('href'))
      .toBe('https://open.spotify.com/track/1')
  })

  it('groups backing tracks separately and respects the owner category', async () => {
    const user = userEvent.setup()
    rpc.mockResolvedValue({ data: { name: 'Gig', archived: false, entries: [{
      id: 'a', title: 'Tune', comment: null, links: [
        { type: 'youtube', url: 'https://youtu.be/a', title: 'Backing Track 180 bpm, C, Gypsy' },
        { type: 'youtube', url: 'https://youtu.be/b', title: 'Backing Track 140 bpm', kind: 'recording' },
        { type: 'spotify', url: 'https://open.spotify.com/track/1', title: 'Live', kind: 'backing' },
      ],
    }] }, error: null })
    render(<SharedSetlistPage token="secret" />)
    await user.click(await screen.findByText('3 links'))
    const listen = await screen.findByRole('group', { name: 'Listen for Tune' })
    expect(within(listen).getByRole('link', { name: 'Backing Track 140 bpm' })).toBeTruthy()
    const backing = screen.getByRole('group', { name: 'Backing tracks for Tune' })
    expect(within(backing).getByRole('link', { name: 'Backing Track 180 bpm, C, Gypsy' }).textContent).toBe('180 bpm · C · Gypsy')
    expect(within(backing).getByRole('link', { name: 'Live' })).toBeTruthy()
  })

  it('moves a link to backing tracks when its title is discovered', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ title: 'Backing Track 120 bpm' }) }))
    rpc.mockResolvedValue({ data: { name: 'Gig', archived: false, entries: [{
      id: 'a', title: 'Tune', comment: null, links: [{ type: 'youtube', url: 'https://youtu.be/new-backing' }],
    }] }, error: null })
    render(<SharedSetlistPage token="title-discovery" />)
    await user.click(await screen.findByText('1 link'))
    const backing = await screen.findByRole('group', { name: 'Backing tracks for Tune' })
    expect(within(backing).getByRole('link', { name: 'Backing Track 120 bpm' }).textContent).toBe('120 bpm')
  })

  it('reorders backing tracks after a missing title is discovered', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ title: 'Backing Track 150 bpm' }) }))
    rpc.mockResolvedValue({ data: { name: 'Gig', archived: false, entries: [{
      id: 'a', title: 'Tune', comment: null, links: [
        { type: 'youtube', url: 'https://youtu.be/late-190', title: 'Backing Track 190 bpm' },
        { type: 'youtube', url: 'https://youtu.be/late-150', kind: 'backing' },
      ],
    }] }, error: null })
    render(<SharedSetlistPage token="sort-discovery" />)
    await user.click(await screen.findByText('2 links'))
    await screen.findByRole('link', { name: 'Backing Track 150 bpm' })
    const backing = screen.getByRole('group', { name: 'Backing tracks for Tune' })
    expect(within(backing).getAllByRole('link').map((link) => link.textContent)).toEqual(['150 bpm', '190 bpm'])
  })

  it('keeps a manually corrected link in Listen when a backing title is discovered', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ title: 'Backing Track 120 bpm' }) }))
    rpc.mockResolvedValue({ data: { name: 'Gig', archived: false, entries: [{
      id: 'a', title: 'Tune', comment: null, links: [{ type: 'youtube', url: 'https://youtu.be/manual-recording', kind: 'recording' }],
    }] }, error: null })
    render(<SharedSetlistPage token="manual-discovery" />)
    await user.click(await screen.findByText('1 link'))
    const link = await screen.findByRole('link', { name: 'Backing Track 120 bpm' })
    expect(within(screen.getByRole('group', { name: 'Listen for Tune' })).getByRole('link', { name: 'Backing Track 120 bpm' })).toBe(link)
    expect(screen.queryByRole('group', { name: 'Backing tracks for Tune' })).toBeNull()
  })

  it('keeps each tune’s links independent and hides the control for invalid links', async () => {
    const user = userEvent.setup()
    rpc.mockResolvedValue({ data: { name: 'Gig', archived: false, entries: [
      { id: 'a', title: 'First', comment: null, links: [{ type: 'youtube', url: 'https://youtu.be/first', title: 'First recording' }] },
      { id: 'b', title: 'Second', comment: null, links: [{ type: 'youtube', url: 'https://youtu.be/second', title: 'Second recording' }] },
      { id: 'c', title: 'Invalid', comment: null, links: [{ type: 'other', url: 'javascript:alert(1)' }] },
    ] }, error: null })
    render(<SharedSetlistPage token="independent-links" />)
    const first = await screen.findByLabelText('1 link for First')
    const second = screen.getByLabelText('1 link for Second')
    expect(screen.queryByLabelText('1 link for Invalid')).toBeNull()
    first.focus()
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('link', { name: 'First recording' })).toBeTruthy()
    expect(second.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('link', { name: 'Second recording' })).toBeNull()
    await user.click(second)
    expect(await screen.findByRole('link', { name: 'Second recording' })).toBeTruthy()
    expect(first.getAttribute('aria-expanded')).toBe('true')
  })

  it('shows linked videos in the player for a tune without a score', async () => {
    rpc.mockImplementation(async (name: string) => name === 'sm_shared_setlist'
      ? { data: { name: 'Gig', archived: false, entries: [
        { id: 'a', title: 'Tune', comment: null, is_placeholder: false, score_path: null,
          links: [{ type: 'youtube', url: 'https://youtu.be/abcdefghijk' }] },
      ] }, error: null }
      : { data: null, error: null })
    const user = userEvent.setup()
    render(<SharedSetlistPage token="secret" />)
    await user.click(await screen.findByRole('button', { name: 'Play' }))
    const player = await screen.findByRole('dialog', { name: 'Live mode: Gig' })
    expect(within(player).getByText('No score attached. Choose a linked video instead.')).toBeTruthy()
  })

  it('downloads the selected score with its actual file type and omits missing scores', async () => {
    const user = userEvent.setup()
    const data = { slice: () => ({ arrayBuffer: async () => new Uint8Array([0xff, 0xd8, 0xff]).buffer }) }
    download.mockResolvedValue({ data, error: null })
    rpc.mockResolvedValue({ data: { name: 'Gig', archived: false, entries: [
      { id: 'a', title: 'Tune', comment: null, score_path: 'private/score.pdf' },
      { id: 'b', title: 'Break', comment: null, score_path: null },
    ] }, error: null })
    render(<SharedSetlistPage token="secret" />)
    await user.click(await screen.findByRole('button', { name: 'Download score for Tune' }))
    expect(download).toHaveBeenCalledWith('private/score.pdf')
    expect(exportFile).toHaveBeenCalledWith(data, 'Tune.jpg')
    expect(screen.getAllByRole('button', { name: 'Download score for Tune' })).toHaveLength(1)
  })

  it('shows a download failure', async () => {
    const user = userEvent.setup()
    download.mockResolvedValue({ data: null, error: new Error('Access denied') })
    rpc.mockResolvedValue({ data: { name: 'Gig', archived: false, entries: [
      { id: 'a', title: 'Tune', comment: null, score_path: 'private/score.pdf' },
    ] }, error: null })
    render(<SharedSetlistPage token="secret" />)
    await user.click(await screen.findByRole('button', { name: 'Download score for Tune' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Access denied')
  })

  it('plays the setlist and saves notes from the player', async () => {
    const user = userEvent.setup()
    rpc.mockImplementation(async (name: string) => name === 'sm_shared_setlist'
      ? { data: { name: 'Gig', archived: false, entries: [{ id: 'b', title: 'Break', comment: null, score_path: null }] }, error: null }
      : { data: null, error: null })
    render(<SharedSetlistPage token="secret" />)
    await user.click(await screen.findByRole('button', { name: 'Play' }))
    const player = await screen.findByRole('dialog', { name: 'Live mode: Gig' })
    await user.click(within(player).getByRole('button', { name: 'Add comment for Break' }))
    await user.type(within(player).getByRole('textbox', { name: 'Comment for Break' }), 'Drink')
    await user.tab()
    expect(rpc).toHaveBeenCalledWith('sm_shared_setlist_edit', { share_token: 'secret', action: 'comment', entry_id: 'b', value: 'Drink' })
    await user.click(within(player).getByRole('button', { name: /Exit/ }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('swipes between placeholders in the player', async () => {
    const user = userEvent.setup()
    rpc.mockImplementation(async (name: string) => name === 'sm_shared_setlist'
      ? { data: { name: 'Gig', archived: false, entries: [
        { id: 'a', title: 'Break', comment: null, score_path: null }, { id: 'b', title: 'Encore', comment: null, score_path: null }] }, error: null }
      : { data: null, error: null })
    render(<SharedSetlistPage token="secret" />)
    await user.click(await screen.findByRole('button', { name: 'Play' }))
    const player = await screen.findByRole('dialog', { name: 'Live mode: Gig' })
    const cue = player.querySelector('.player-cue') as HTMLElement
    fireEvent.touchStart(cue, { touches: [{ identifier: 1, clientX: 250, clientY: 100 }] })
    fireEvent.touchEnd(cue, { touches: [], changedTouches: [{ identifier: 1, clientX: 100, clientY: 100 }] })
    expect(within(player).getByText('Tune 2 of 2')).toBeTruthy()
  })

  it('renames a placeholder but not a tune', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'prompt').mockReturnValue(' Announcements ')
    rpc.mockImplementation(async (name: string) => name === 'sm_shared_setlist'
      ? { data: { name: 'Gig', archived: false, entries: [
        { id: 'a', title: 'Break', comment: null, is_placeholder: true }, { id: 'b', title: 'Tune', comment: null, is_placeholder: false }] }, error: null }
      : { data: null, error: null })
    render(<SharedSetlistPage token="secret" />)
    expect(screen.queryByRole('button', { name: 'Rename Tune' })).toBeNull()
    await user.click(await screen.findByRole('button', { name: 'Rename Break' }))
    expect(rpc).toHaveBeenCalledWith('sm_shared_setlist_edit', expect.objectContaining({ action: 'rename', entry_id: 'a', value: 'Announcements' }))
  })

  it('moves an entry to a new position with the reorder handle keys', async () => {
    const user = userEvent.setup()
    rpc.mockImplementation(async (name: string) => name === 'sm_shared_setlist'
      ? { data: { name: 'Gig', archived: false, entries: [
        { id: 'a', title: 'One', comment: null }, { id: 'b', title: 'Two', comment: null }] }, error: null }
      : { data: null, error: null })
    render(<SharedSetlistPage token="secret" />)
    const handle = await screen.findByRole('button', { name: 'Reorder One' })
    handle.focus()
    await user.keyboard('{ArrowDown}')
    expect(rpc).toHaveBeenCalledWith('sm_shared_setlist_edit', expect.objectContaining({ action: 'move', entry_id: 'a', value: '1' }))
  })

  it('exports the setlist as Markdown', async () => {
    const user = userEvent.setup()
    rpc.mockImplementation(async (name: string) => name === 'sm_shared_setlist'
      ? { data: { name: 'Gig', archived: false, entries: [{ id: 'a', title: 'Tune', comment: 'Solo', musical_key: 'C major', composers: ['A', 'B'] }] }, error: null }
      : { data: null, error: null })
    render(<SharedSetlistPage token="secret" />)
    await user.click(await screen.findByRole('tab', { name: 'Export' }))
    await user.click(screen.getByRole('button', { name: /^Export Markdown/ }))
    await waitFor(() => expect(exportFile).toHaveBeenCalledWith(expect.any(Blob), 'Gig.md'))
    const text = await (exportFile.mock.calls[0][0] as Blob).text()
    expect(text).toContain('## 1. Tune')
    expect(text).toContain('C major')
    expect(text).toContain('A, B')
    expect(text).toContain('> Solo')
  })

  it('exports all scores as a ZIP from the Export tab', async () => {
    const user = userEvent.setup()
    rpc.mockImplementation(async (name: string) => name === 'sm_shared_setlist'
      ? { data: { name: 'Gig', archived: false, entries: [{ id: 'a', title: 'Tune', comment: '', score_path: 'p/a.pdf' }] }, error: null }
      : { data: null, error: null })
    download.mockResolvedValue({ data: new Blob(['%PDF-1.4']), error: null })
    render(<SharedSetlistPage token="secret" />)
    await user.click(await screen.findByRole('tab', { name: 'Export' }))
    await user.click(screen.getByRole('button', { name: /^Export scores \(ZIP\)/ }))
    await waitFor(() => expect(exportFile).toHaveBeenCalledWith(expect.any(Blob), 'Gig scores.zip'))
  })

  it('removes an entry after confirmation', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<SharedSetlistPage token="secret" />)
    await user.click(await screen.findByRole('button', { name: 'Remove Break' }))
    expect(rpc).toHaveBeenCalledWith('sm_shared_setlist_edit', { share_token: 'secret', action: 'remove', entry_id: 'b' })
  })

  it('updates the list and shows a notice when someone else edits it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      render(<SharedSetlistPage token="secret" />)
      await screen.findByRole('heading', { name: 'Gig' })
      rpc.mockImplementation(async () => ({ data: { name: 'Gig', archived: false, entries: [{ id: 'a', title: 'Tune', comment: null }, { id: 'c', title: 'Waltz', comment: null }] }, error: null }))
      await vi.advanceTimersByTimeAsync(15500)
      expect(await screen.findByText('Waltz')).toBeTruthy()
      expect(screen.getByRole('status').textContent).toMatch(/changed by someone else/)
    } finally { vi.useRealTimers() }
  })

  it('shows a QR code and link on the Share tab', async () => {
    const user = userEvent.setup()
    render(<SharedSetlistPage token="secret" />)
    await user.click(await screen.findByRole('tab', { name: 'Share' }))
    expect(await screen.findByAltText('QR code for the share link')).toBeTruthy()
    expect((screen.getByRole('textbox', { name: 'Share link' }) as HTMLInputElement).value).toContain('#share=secret')
  })

  it('lists changes in a history tab and rolls back to before a change', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    rpc.mockImplementation(async (name: string) => {
      if (name === 'sm_shared_setlist') return { data: { name: 'Gig', archived: false, entries: [{ id: 'a', title: 'Tune', comment: null }] }, error: null }
      if (name === 'sm_shared_setlist_history') return { data: [{ id: 7, created_at: '2026-01-01T10:00:00Z', action: 'comment', detail: { title: 'Tune', from: 'Old', to: 'New' } }], error: null }
      return { data: null, error: null }
    })
    render(<SharedSetlistPage token="secret" />)
    await screen.findByRole('heading', { name: 'Gig' })
    await user.click(screen.getByRole('tab', { name: 'History' }))
    expect(await screen.findByText('Comment edited')).toBeTruthy()
    expect(screen.getByText('Old').tagName).toBe('DEL')
    expect(screen.getByText('New').tagName).toBe('INS')
    await user.click(screen.getByRole('button', { name: 'Roll back to before this' }))
    expect(rpc).toHaveBeenCalledWith('sm_shared_setlist_restore', { share_token: 'secret', history_id: 7 })
    expect(await screen.findByRole('tab', { name: 'Setlist', selected: true })).toBeTruthy()
  })

  it('creates a link and lets the owner revoke it', async () => {
    const user = userEvent.setup()
    rpc.mockImplementation(async (name: string) => ({ data: name === 'sm_setlist_share_create' ? 'secret' : null, error: null }))
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<SetlistSharing setlistId="list1" />)
    await user.click(screen.getByRole('button', { name: 'Share setlist' }))
    const link = await screen.findByRole('textbox', { name: 'Share link' }) as HTMLInputElement
    expect(await screen.findByAltText('QR code for the share link')).toBeTruthy()
    expect(new URL(link.value).hash).toBe('#share=secret')
    await user.click(screen.getByRole('button', { name: 'Revoke link' }))
    expect(rpc).toHaveBeenCalledWith('sm_setlist_share_revoke', { list_id: 'list1' })
    expect(within(document.body).queryByRole('textbox', { name: 'Share link' })).toBeNull()
  })
})
