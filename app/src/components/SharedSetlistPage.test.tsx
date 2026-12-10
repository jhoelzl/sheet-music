import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SharedSetlistPage } from './SharedSetlistPage'
import { SetlistSharing } from './SetlistSharing'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('../supabase', () => ({ supabase: { rpc } }))

describe('shared setlist', () => {
  beforeEach(() => {
    rpc.mockReset()
    rpc.mockImplementation(async (name: string) => name === 'sm_shared_setlist'
      ? { data: { name: 'Gig', archived: false, entries: [{ id: 'a', title: 'Tune', comment: null }, { id: 'b', title: 'Break', comment: null }] }, error: null }
      : { data: null, error: null })
  })
  afterEach(() => { cleanup(); vi.restoreAllMocks() })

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
    expect(within(entries[0]).getByText('Key: G major')).toBeTruthy()
    expect(within(entries[1]).queryByText(/Key:/)).toBeNull()
  })

  it('creates a link and lets the owner revoke it', async () => {
    const user = userEvent.setup()
    rpc.mockImplementation(async (name: string) => ({ data: name === 'sm_setlist_share_create' ? 'secret' : null, error: null }))
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<SetlistSharing setlistId="list1" />)
    await user.click(screen.getByRole('button', { name: 'Share setlist' }))
    const link = await screen.findByRole('textbox', { name: 'Share link' }) as HTMLInputElement
    expect(new URL(link.value).hash).toBe('#share=secret')
    await user.click(screen.getByRole('button', { name: 'Revoke link' }))
    expect(rpc).toHaveBeenCalledWith('sm_setlist_share_revoke', { list_id: 'list1' })
    expect(within(document.body).queryByRole('textbox', { name: 'Share link' })).toBeNull()
  })
})
