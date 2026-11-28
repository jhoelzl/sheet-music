import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLibrary } from '../hooks/useLibrary'
import { ComposersPage } from './ComposersPage'
import { Library } from './Library'
import { Toasts } from './Toasts'

const mocks = vi.hoisted(() => ({ from: vi.fn(), insert: vi.fn(), update: vi.fn() }))
vi.mock('../supabase', () => ({ supabase: { from: mocks.from } }))

function TestPage() {
  const lib = useLibrary()
  return <><Toasts lib={lib} /><ComposersPage lib={lib} /></>
}

function TestNavigation() {
  const lib = useLibrary()
  const [page, setPage] = useState<'library' | 'composers'>('library')
  return <>
    <button onClick={() => setPage('library')}>Library tab</button>
    <button onClick={() => setPage('composers')}>Composers tab</button>
    {page === 'library' ? <Library lib={lib} isIOS /> : <ComposersPage lib={lib} />}
  </>
}

describe('composer management', () => {
  beforeEach(() => {
    const composers = [
      { id: '1', name: 'Clara Schumann', born_year: null, died_year: null, notes: null },
      { id: '2', name: 'Johann Bach', born_year: null, died_year: null, notes: null },
    ]
    const pieces = [
      { id: 'p1', composer_id: '1', title: 'Romance', instruments: ['piano'], links: [{ type: 'youtube', url: 'https://youtu.be/abcdefghi' }] },
      { id: 'p2', composer_id: '2', title: 'Prelude', instruments: ['piano'], links: [{ type: 'youtube', url: 'https://youtu.be/abcdefghj' }] },
    ]
    mocks.insert.mockResolvedValue({ error: null })
    mocks.update.mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) })
    mocks.from.mockImplementation((table: string) => ({
      select: () => table === 'sm_setlists' || table === 'sm_setlist_pieces' ? (() => {
        const query = { is: () => query, order: () => query, range: () => Promise.resolve({ data: [], error: null }) }
        return query
      })() : ({
        order: () => {
          const result = { data: table === 'sm_composers' ? composers : table === 'sm_pieces' ? pieces : [], error: null }
          return Object.assign(Promise.resolve(result), { limit: () => Promise.resolve(result) })
        },
      }),
      insert: mocks.insert,
      update: mocks.update,
    }))
  })

  afterEach(() => { cleanup(); vi.clearAllMocks() })

  it('keeps composer creation on the iOS Composers page', async () => {
    const user = userEvent.setup()
    render(<TestNavigation />)
    await waitFor(() => expect((screen.getByRole('button', { name: '+ Piece' }) as HTMLButtonElement).disabled).toBe(false))
    expect(screen.queryByRole('button', { name: '+ Composer' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Composers tab' }))
    await user.click(screen.getByRole('button', { name: '+ Composer' }))
    expect(screen.getByLabelText('Composer name')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Library tab' }))
    expect(screen.queryByLabelText('Composer name')).toBeNull()
    await user.click(screen.getByRole('button', { name: '+ Piece' }))
    expect(screen.getByLabelText('Title')).toBeTruthy()
  })

  it('shows only a composer’s pieces and playable videos when expanded', async () => {
    const user = userEvent.setup()
    const { container } = render(<TestPage />)
    await screen.findByRole('heading', { name: 'Clara Schumann' })

    await user.click(screen.getAllByText('Show pieces and videos', { exact: true })[0])
    const claraSection = within(container.querySelector('.composer-section')!)
    expect(await claraSection.findAllByText('Romance')).toHaveLength(2)
    expect(claraSection.queryByText('Prelude')).toBeNull()
    await user.click(claraSection.getByRole('button', { name: 'Play Romance' }))
    expect(claraSection.getByTitle('Romance').getAttribute('src')).toContain('youtube-nocookie.com/embed/abcdefghi')
  })

  it('rejects duplicate names regardless of case and surrounding spaces', async () => {
    const user = userEvent.setup()
    render(<TestPage />)
    await screen.findByRole('heading', { name: 'Clara Schumann' })
    await user.click(screen.getByRole('button', { name: '+ Composer' }))
    await user.type(screen.getByLabelText('Composer name'), '  clara schumann  ')
    await user.click(screen.getByRole('button', { name: 'Add composer' }))

    expect((await screen.findByRole('alert')).textContent).toContain('A composer with this name already exists.')
    expect(mocks.insert).not.toHaveBeenCalled()
    expect((screen.getByLabelText('Composer name') as HTMLInputElement).value).toBe('  clara schumann  ')
  })

  it('keeps the form open when the database rejects a duplicate', async () => {
    mocks.insert.mockResolvedValue({ error: { code: '23505', message: 'duplicate key violates unique constraint "sm_composers_name_user_unique"' } })
    const user = userEvent.setup()
    render(<TestPage />)
    await screen.findByRole('heading', { name: 'Clara Schumann' })
    await user.click(screen.getByRole('button', { name: '+ Composer' }))
    await user.type(screen.getByLabelText('Composer name'), 'Fanny Mendelssohn')
    await user.click(screen.getByRole('button', { name: 'Add composer' }))

    expect((await screen.findByRole('alert')).textContent).toContain('A composer with this name already exists.')
    await waitFor(() => expect((screen.getByRole('button', { name: 'Add composer' }) as HTMLButtonElement).disabled).toBe(false))
    expect((screen.getByLabelText('Composer name') as HTMLInputElement).value).toBe('Fanny Mendelssohn')
  })

  it('creates a new composer and closes the form on success', async () => {
    const user = userEvent.setup()
    render(<TestPage />)
    await screen.findByRole('heading', { name: 'Clara Schumann' })
    await user.click(screen.getByRole('button', { name: '+ Composer' }))
    await user.type(screen.getByLabelText('Composer name'), '  Fanny Mendelssohn  ')
    await user.click(screen.getByRole('button', { name: 'Add composer' }))

    await waitFor(() => expect(mocks.insert).toHaveBeenCalledWith({ name: 'Fanny Mendelssohn' }))
    await waitFor(() => expect(screen.queryByLabelText('Composer name')).toBeNull())
  })

  it('rejects renaming a composer to an existing name', async () => {
    const user = userEvent.setup()
    render(<TestPage />)
    await screen.findByRole('heading', { name: 'Clara Schumann' })
    await user.click(screen.getByRole('button', { name: 'Rename Johann Bach' }))
    const input = screen.getByLabelText('Composer name')
    await user.clear(input)
    await user.type(input, '  CLARA SCHUMANN  {Enter}')

    expect((await screen.findByRole('alert')).textContent).toContain('A composer with this name already exists.')
    expect(mocks.update).not.toHaveBeenCalled()
  })
})
