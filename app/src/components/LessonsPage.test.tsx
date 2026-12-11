import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Piece } from '../supabase'
import { isoOf, todayISO } from '../lib/dates'
import { LessonsPage } from './LessonsPage'

type Row = Record<string, unknown>
const mocks = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  fail: '',
  remove: vi.fn(),
  openMaterialPdf: vi.fn(),
  openPdf: vi.fn(),
  cleanupFiles: vi.fn(),
  dirty: vi.fn(),
}))

vi.mock('../supabase', () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    storage: { from: () => ({ upload: vi.fn(), remove: mocks.remove }) },
    from: (table: string) => {
      let action = 'select'
      let values: Row = {}
      let returning = false
      const filters: Record<string, unknown> = {}
      const execute = () => {
        if (mocks.fail === `${table}:${action}`) return { data: null, error: { message: 'Database unavailable', code: '23514' } }
        const rows = mocks.tables[table]
        const matches = (row: Row) => Object.entries(filters).every(([key, value]) => row[key] === value)
        if (action === 'insert') {
          const row = { ...values, ...(!values.id && table !== 'sm_lesson_pieces' && table !== 'sm_lesson_materials' && table !== 'sm_material_groups' ? { id: `id-${rows.length + 1}` } : {}) }
          rows.push(row)
          return { data: row, error: null }
        }
        if (action === 'update') {
          const updated = rows.filter(matches)
          updated.forEach((row) => Object.assign(row, values))
          return { data: returning ? updated[0] ?? null : null, error: null }
        }
        if (action === 'delete') mocks.tables[table] = rows.filter((row) => !matches(row))
        return { data: action === 'select' ? rows.filter(matches).map((row) => ({ ...row })) : null, error: null }
      }
      const query = {
        select: () => { returning = true; return query },
        order: () => query,
        insert: (row: Row) => { action = 'insert'; values = row; return query },
        update: (row: Row) => { action = 'update'; values = row; return query },
        delete: () => { action = 'delete'; return query },
        eq: (key: string, value: unknown) => { filters[key] = value; return query },
        single: async () => {
          const result = execute()
          return action === 'select' && Array.isArray(result.data) ? { ...result, data: result.data[0] ?? null } : result
        },
        maybeSingle: async () => execute(),
        then: (resolve: (result: ReturnType<typeof execute>) => unknown) => Promise.resolve(execute()).then(resolve),
      }
      return query
    },
  },
}))

const piece: Piece = {
  id: 'p1', composer_id: 'c1', title: 'Autumn Leaves', instruments: ['guitar'],
  pdf_path: null, play_progress: 0, difficulty: null, rating: null, notes: null,
}
const lib = {
  pieces: [piece], hiddenIds: new Set<string>(), composerNamesOf: () => 'Joseph Kosma',
  openPdf: mocks.openPdf, openMaterialPdf: mocks.openMaterialPdf,
}

describe('lessons', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/?page=lessons')
    mocks.tables = {
      sm_lessons: [{ id: 'l1', lesson_date: '2026-11-18', title: 'Guitar', notes: '' }],
      sm_lesson_groups: [{ id: 'g1', teacher_name: 'Alex', instrument: 'guitar' }],
      sm_teaching_materials: [], sm_lesson_pieces: [], sm_lesson_materials: [],
    }
    mocks.fail = ''
    vi.spyOn(window, 'confirm').mockReturnValue(true)
  })
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.clearAllMocks(); vi.unstubAllGlobals() })

  it('restores the selected group and lesson from the URL', async () => {
    mocks.tables.sm_lessons[0].group_id = 'g1'
    mocks.tables.sm_lessons.push({ id: 'l2', lesson_date: '2026-11-19', title: 'Second', notes: '', group_id: 'g1' })
    const user = userEvent.setup()
    const rendered = render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    await screen.findByLabelText('Notes (Markdown)')
    await user.selectOptions(screen.getByLabelText('Show lessons for'), 'g1')
    await user.click(screen.getByRole('button', { name: /Second/ }))
    expect(Object.fromEntries(new URLSearchParams(window.location.search))).toMatchObject({ lessonGroup: 'g1', lesson: 'l2' })
    rendered.unmount()
    render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    expect(await screen.findByLabelText('Title')).toHaveProperty('value', 'Second')
    expect(screen.getByLabelText('Show lessons for')).toHaveProperty('value', 'g1')
  })

  it('falls back to available lessons for an invalid group and lesson URL', async () => {
    window.history.replaceState(null, '', '/?lessonGroup=missing&lesson=missing')
    render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    expect(await screen.findByLabelText('Title')).toHaveProperty('value', 'Guitar')
    expect(screen.getByLabelText('Show lessons for')).toHaveProperty('value', 'all')
  })

  it('follows history navigation to a different group and lesson', async () => {
    mocks.tables.sm_lessons[0].group_id = 'g1'
    mocks.tables.sm_lesson_groups.push({ id: 'g2', teacher_name: 'Blair', instrument: 'piano' })
    mocks.tables.sm_lessons.push({ id: 'l2', lesson_date: '2026-11-19', title: 'Piano', notes: '', group_id: 'g2' })
    render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    await screen.findByLabelText('Notes (Markdown)')
    act(() => {
      window.history.pushState(null, '', '/?lessonGroup=g2&lesson=l2')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await waitFor(() => expect(screen.getByLabelText('Title')).toHaveProperty('value', 'Piano'))
    expect(screen.getByLabelText('Show lessons for')).toHaveProperty('value', 'g2')
  })

  it('creates groups and assigns existing and new lessons, with filtered activity', async () => {
    mocks.tables.sm_lessons[0].lesson_date = todayISO()
    const user = userEvent.setup()
    const rendered = render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    await screen.findByLabelText('Notes (Markdown)')
    expect(screen.queryByLabelText('Teacher name')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Add group' }))
    expect((screen.getByLabelText('Lesson group') as HTMLSelectElement).value).toBe('')
    await user.selectOptions(screen.getByLabelText('Lesson group'), 'g1')
    await user.click(screen.getByRole('button', { name: 'Save lesson' }))
    await waitFor(() => expect(mocks.tables.sm_lessons[0].group_id).toBe('g1'))
    await user.type(screen.getByLabelText('Teacher name'), 'Blair')
    await user.selectOptions(screen.getByLabelText('Instrument'), 'piano')
    await user.click(screen.getByRole('button', { name: 'Create group' }))
    await waitFor(() => expect(mocks.tables.sm_lesson_groups).toHaveLength(2))
    await user.type(screen.getByLabelText('Lesson title'), 'Piano lesson')
    await user.click(screen.getByRole('button', { name: 'Add lesson' }))
    await waitFor(() => expect(mocks.tables.sm_lessons[1].group_id).toBe('id-2'))
    await user.selectOptions(screen.getByLabelText('Show lessons for'), 'g1')
    expect(screen.getByText('1 lesson today')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Guitar/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Piano lesson/ })).toBeNull()
    rendered.unmount()
    render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    await screen.findByLabelText('Notes (Markdown)')
    await user.selectOptions(screen.getByLabelText('Show lessons for'), 'id-2')
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Piano lesson')
    expect((screen.getByLabelText('Lesson group') as HTMLSelectElement).value).toBe('id-2')
  })

  it('shows errors and preserves group inputs when a group cannot be saved', async () => {
    mocks.fail = 'sm_lesson_groups:insert'
    const user = userEvent.setup()
    render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    await screen.findByLabelText('Notes (Markdown)')
    await user.click(screen.getByRole('button', { name: 'Add group' }))
    await user.type(screen.getByLabelText('Teacher name'), 'Blair')
    await user.click(screen.getByRole('button', { name: 'Create group' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Database unavailable')
    expect((screen.getByLabelText('Teacher name') as HTMLInputElement).value).toBe('Blair')
    expect(mocks.tables.sm_lesson_groups).toHaveLength(1)
  })

  it('moves a lesson between groups without losing its links', async () => {
    mocks.tables.sm_lessons[0].group_id = 'g1'
    mocks.tables.sm_lesson_groups.push({ id: 'g2', teacher_name: 'Blair', instrument: 'piano' })
    mocks.tables.sm_lesson_pieces = [{ lesson_id: 'l1', piece_id: 'p1' }]
    const user = userEvent.setup()
    render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    await screen.findByLabelText('Notes (Markdown)')
    await user.selectOptions(screen.getByLabelText('Show lessons for'), 'g1')
    await user.selectOptions(screen.getByLabelText('Lesson group'), 'g2')
    await user.click(screen.getByRole('button', { name: 'Save lesson' }))
    await waitFor(() => expect(mocks.tables.sm_lessons[0].group_id).toBe('g2'))
    expect((screen.getByLabelText('Show lessons for') as HTMLSelectElement).value).toBe('all')
    expect(screen.getByRole('button', { name: 'Delete Autumn Leaves from Guitar' })).toBeTruthy()
    expect(mocks.tables.sm_lesson_pieces).toEqual([{ lesson_id: 'l1', piece_id: 'p1' }])
  })

  it('protects unsaved lessons when switching groups and keeps occupied groups', async () => {
    mocks.tables.sm_lessons[0].group_id = 'g1'
    mocks.tables.sm_lesson_groups.push({ id: 'g2', teacher_name: 'Blair', instrument: 'piano' })
    const user = userEvent.setup()
    render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    await user.type(await screen.findByLabelText('Notes (Markdown)'), 'Unsaved')
    vi.mocked(window.confirm).mockReturnValue(false)
    await user.selectOptions(screen.getByLabelText('Show lessons for'), 'g2')
    expect((screen.getByLabelText('Show lessons for') as HTMLSelectElement).value).toBe('all')
    expect((screen.getByLabelText('Notes (Markdown)') as HTMLTextAreaElement).value).toBe('Unsaved')
    vi.mocked(window.confirm).mockReturnValue(true)
    await user.selectOptions(screen.getByLabelText('Show lessons for'), 'g1')
    await user.click(screen.getByRole('button', { name: 'Delete group' }))
    expect(screen.getByRole('alert').textContent).toContain('Move or delete')
    expect(mocks.tables.sm_lesson_groups).toHaveLength(2)
    await user.clear(screen.getByLabelText('Edit teacher name'))
    await user.type(screen.getByLabelText('Edit teacher name'), 'Alice')
    await user.click(screen.getByRole('button', { name: 'Save group' }))
    await waitFor(() => expect(mocks.tables.sm_lesson_groups[0].teacher_name).toBe('Alice'))
    await user.selectOptions(screen.getByLabelText('Show lessons for'), 'g2')
    await user.click(screen.getByRole('button', { name: 'Delete group' }))
    await waitFor(() => expect(mocks.tables.sm_lesson_groups).toHaveLength(1))
  })

  it('saves markdown notes and links a tune and reusable material across reloads', async () => {
    mocks.tables.sm_teaching_materials = [{ id: 'm1', title: 'Chord concepts', pdf_path: 'u1/chords.pdf', tags: [] }]
    const user = userEvent.setup()
    const rendered = render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    const notes = await screen.findByLabelText('Notes (Markdown)')
    await user.type(notes, '# Practice{Enter}**Swing**')
    expect(within(screen.getByRole('region', { name: 'Notes preview' })).getByText('Swing').tagName).toBe('STRONG')
    await user.click(screen.getByRole('button', { name: 'Save lesson' }))
    await waitFor(() => expect(mocks.tables.sm_lessons[0].notes).toBe('# Practice\n**Swing**'))

    await user.type(screen.getByRole('searchbox', { name: 'Search tunes' }), 'autumn')
    await user.click(screen.getByRole('button', { name: 'Add Autumn Leaves to Guitar' }))
    await waitFor(() => expect(mocks.tables.sm_lesson_pieces).toEqual([{ lesson_id: 'l1', piece_id: 'p1' }]))

    const materialSearch = screen.getByRole('searchbox', { name: 'Search materials for guitar' })
    await user.type(materialSearch, 'chord{Enter}')
    await waitFor(() => expect(mocks.tables.sm_lesson_materials).toEqual([{ lesson_id: 'l1', material_id: 'm1' }]))
    rendered.unmount()

    render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    expect((await screen.findByLabelText('Notes (Markdown)') as HTMLTextAreaElement).value).toBe('# Practice\n**Swing**')
    expect(screen.getByRole('button', { name: 'Delete Autumn Leaves from Guitar' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Open material Chord concepts' }))
    expect(mocks.openMaterialPdf).toHaveBeenCalledWith(expect.objectContaining({ title: 'Chord concepts' }), expect.any(Array))
  })

  it('opens the correct linked tune, including tunes without a score', async () => {
    const first = { ...piece, pdf_path: 'u/a.pdf', scores: [{ id: 's1', piece_id: 'p1', pdf_path: 'u/a.pdf', pdf_pages: 1, musical_key: null, instrument: 'guitar' as const, lead_sheet: false, tags: ['guitar'], position: 0 }] }
    const second = { ...piece, id: 'p2', title: 'Blue Bossa', pdf_path: 'u/b.pdf', scores: [{ ...first.scores[0], id: 's2', piece_id: 'p2', pdf_path: 'u/b.pdf' }] }
    const third = { ...piece, id: 'p3', title: 'No score' }
    const user = userEvent.setup()
    const data = { ...lib, pieces: [first, second, third] }
    const rendered = render(<LessonsPage lib={data} onDirtyChange={mocks.dirty} />)
    const search = await screen.findByRole('searchbox', { name: 'Search tunes' })
    for (const [query, title] of [['autumn', 'Autumn Leaves'], ['blue', 'Blue Bossa'], ['no score', 'No score']]) {
      await user.type(search, `${query}{Enter}`)
      await screen.findByRole('button', { name: `Show details for ${title}` })
    }
    expect(mocks.tables.sm_lesson_pieces).toHaveLength(3)
    rendered.unmount()
    render(<LessonsPage lib={data} onDirtyChange={mocks.dirty} />)
    await user.click(await screen.findByRole('button', { name: 'Show details for Blue Bossa' }))
    const secondDetails = screen.getByRole('region', { name: 'Details for Blue Bossa' })
    await user.click(within(secondDetails).getByRole('button', { name: 'Open score' }))
    expect(mocks.openPdf).toHaveBeenLastCalledWith(second)
    await user.click(screen.getByRole('button', { name: 'Show details for Autumn Leaves' }))
    expect(screen.queryByRole('region', { name: 'Details for Blue Bossa' })).toBeNull()
    await user.click(within(screen.getByRole('region', { name: 'Details for Autumn Leaves' })).getByRole('button', { name: 'Open score' }))
    expect(mocks.openPdf).toHaveBeenLastCalledWith(first)
    await user.click(screen.getByRole('button', { name: 'Show details for No score' }))
    expect(within(screen.getByRole('region', { name: 'Details for No score' })).getByText('No PDF attached')).toBeTruthy()
  })

  it('previews nested lesson notes as nested lists', async () => {
    mocks.tables.sm_lessons[0].notes = '- Chromatische Treppen Übungen\n    - Auf 9. Bund beginnen\n- Vaya con dios\n    - Melodie weiterüben'
    render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    const preview = await screen.findByRole('region', { name: 'Notes preview' })
    const items = preview.querySelectorAll('.md > ul > li')
    expect(items).toHaveLength(2)
    expect(items[0].querySelector('ul > li')?.textContent).toBe('Auf 9. Bund beginnen')
    expect(items[1].querySelector('ul > li')?.textContent).toBe('Melodie weiterüben')
  })

  it('shows lesson activity by date and opens a lesson from the heatmap', async () => {
    const today = todayISO()
    const yesterday = new Date()
    yesterday.setDate(yesterday.getDate() - 1)
    const previousDate = isoOf(yesterday)
    mocks.tables.sm_lessons = [
      { id: 'l1', lesson_date: today, title: 'Today lesson', notes: '' },
      { id: 'l2', lesson_date: previousDate, title: 'Previous lesson', notes: '' },
      { id: 'l3', lesson_date: previousDate, title: 'Another lesson', notes: '' },
    ]
    const user = userEvent.setup()
    render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    await screen.findByLabelText('Notes (Markdown)')
    expect(screen.getByText('1 lesson today')).toBeTruthy()
    expect(screen.queryByLabelText('Lesson calendar')).toBeNull()
    await user.click(screen.getByRole('button', { name: /view activity/i }))
    const calendar = screen.getByRole('region', { name: 'Lesson calendar' })
    expect(within(calendar).getByText('lesson today')).toBeTruthy()
    await user.click(within(calendar).getByRole('button', { name: /2 lessons$/ }))
    const detail = within(calendar).getByRole('button', { name: 'Previous lesson' })
    await user.click(detail)
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Previous lesson')
    await user.click(screen.getByRole('button', { name: /hide activity/i }))
    expect(screen.queryByLabelText('Lesson calendar')).toBeNull()
  })

  it('updates activity only after saving a date change and after deletion', async () => {
    const today = todayISO()
    const yesterday = new Date()
    yesterday.setDate(yesterday.getDate() - 1)
    mocks.tables.sm_lessons[0].lesson_date = isoOf(yesterday)
    const user = userEvent.setup()
    render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    await screen.findByLabelText('Notes (Markdown)')
    await user.click(screen.getByRole('button', { name: /view activity/i }))
    expect(screen.getByText('0 lessons today')).toBeTruthy()
    const date = screen.getByLabelText('Lesson date')
    await user.clear(date)
    await user.type(date, today)
    expect(screen.getByText('0 lessons today')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Save lesson' }))
    await screen.findByText('1 lesson today')
    await user.click(screen.getByRole('button', { name: 'Delete lesson' }))
    await screen.findByText('0 lessons today')
  })

  it('adds newly created lessons to the heatmap', async () => {
    mocks.tables.sm_lessons = []
    const user = userEvent.setup()
    render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    await screen.findByText('No lessons yet.')
    await user.click(screen.getByRole('button', { name: /view activity/i }))
    await user.type(screen.getByLabelText('Lesson title'), 'New lesson')
    await user.click(screen.getByRole('button', { name: 'Add lesson' }))
    await screen.findByText('1 lesson today')
    const calendar = screen.getByRole('region', { name: 'Lesson calendar' })
    await user.click(within(calendar).getByRole('button', { name: /1 lesson$/ }))
    expect(within(calendar).getByRole('button', { name: 'New lesson' })).toBeTruthy()
  })

  it('protects unsaved notes when opening a lesson from the calendar', async () => {
    const yesterday = new Date()
    yesterday.setDate(yesterday.getDate() - 1)
    mocks.tables.sm_lessons[0].lesson_date = todayISO()
    mocks.tables.sm_lessons.push({ id: 'l2', lesson_date: isoOf(yesterday), title: 'Previous', notes: '' })
    vi.mocked(window.confirm).mockReturnValue(false)
    const user = userEvent.setup()
    render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    await user.type(await screen.findByLabelText('Notes (Markdown)'), 'Unsaved notes')
    await user.click(screen.getByRole('button', { name: /view activity/i }))
    const calendar = screen.getByRole('region', { name: 'Lesson calendar' })
    await user.click(within(calendar).getAllByRole('button', { name: /1 lesson$/ })[0])
    await user.click(within(calendar).getByRole('button', { name: 'Previous' }))
    expect(window.confirm).toHaveBeenCalledWith('Discard unsaved lesson changes?')
    expect((screen.getByLabelText('Notes (Markdown)') as HTMLTextAreaElement).value).toBe('Unsaved notes')
  })

  it('does not count upcoming lessons as past activity', async () => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    mocks.tables.sm_lessons[0].lesson_date = isoOf(tomorrow)
    const user = userEvent.setup()
    render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    await screen.findByLabelText('Notes (Markdown)')
    await user.click(screen.getByRole('button', { name: /view activity/i }))
    const calendar = screen.getByRole('region', { name: 'Lesson calendar' })
    expect(within(calendar).getByText(/lessons this week/).textContent).toContain('lessons this week · 0/7 days')
    expect(screen.getByText('0 lessons today')).toBeTruthy()
  })

  it('creates a lesson and keeps materials when deleting it', async () => {
    const user = userEvent.setup()
    render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    await screen.findByLabelText('Notes (Markdown)')
    await user.type(screen.getByLabelText('Lesson title'), 'Scales')
    await user.click(screen.getByRole('button', { name: 'Add lesson' }))
    await waitFor(() => expect(mocks.tables.sm_lessons).toHaveLength(2))
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Scales')
    vi.mocked(window.confirm).mockReturnValueOnce(false)
    await user.click(screen.getByRole('button', { name: 'Delete lesson' }))
    expect(window.confirm).toHaveBeenCalledWith('Delete lesson "Scales"? Its notes and links will also be deleted. Teaching materials and tunes will be kept.')
    expect(mocks.tables.sm_lessons).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: 'Delete lesson' }))
    await waitFor(() => expect(mocks.tables.sm_lessons).toHaveLength(1))
    expect(mocks.remove).not.toHaveBeenCalled()
  })

  it('reuses materials in multiple lessons and unlinks them independently', async () => {
    mocks.tables.sm_lessons.push({ id: 'l2', lesson_date: '2026-11-11', title: 'Previous', notes: '' })
    mocks.tables.sm_teaching_materials.push({ id: 'm1', title: 'Scales', pdf_path: 'u1/scales.pdf', tags: [] })
    mocks.tables.sm_lesson_materials.push({ lesson_id: 'l1', material_id: 'm1' })
    const user = userEvent.setup()
    render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    expect(await screen.findByRole('button', { name: 'Delete material Scales' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /Previous/ }))
    await user.type(screen.getByRole('searchbox', { name: 'Search materials for previous' }), 'scale{Enter}')
    await waitFor(() => expect(mocks.tables.sm_lesson_materials).toHaveLength(2))
    await user.click(screen.getByRole('button', { name: /Guitar/ }))
    await user.click(screen.getByRole('button', { name: 'Delete material Scales' }))
    await waitFor(() => expect(mocks.tables.sm_lesson_materials).toEqual([{ lesson_id: 'l2', material_id: 'm1' }]))
    expect(mocks.remove).not.toHaveBeenCalled()
  })

  it('confirms deleting lesson tune and material references without deleting the originals', async () => {
    mocks.tables.sm_teaching_materials = [{ id: 'm1', title: 'Scales', pdf_path: 'u1/scales.pdf', tags: [] }]
    mocks.tables.sm_lesson_materials = [{ lesson_id: 'l1', material_id: 'm1' }]
    mocks.tables.sm_lesson_pieces = [{ lesson_id: 'l1', piece_id: 'p1' }]
    const user = userEvent.setup()
    render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)

    const tune = await screen.findByRole('button', { name: 'Delete Autumn Leaves from Guitar' })
    vi.mocked(window.confirm).mockReturnValueOnce(false)
    await user.click(tune)
    expect(window.confirm).toHaveBeenLastCalledWith('Delete tune "Autumn Leaves" from lesson "Guitar"? The tune and its scores will be kept.')
    expect(mocks.tables.sm_lesson_pieces).toHaveLength(1)
    await user.click(tune)
    await waitFor(() => expect(mocks.tables.sm_lesson_pieces).toHaveLength(0))

    const material = screen.getByRole('button', { name: 'Delete material Scales' })
    vi.mocked(window.confirm).mockReturnValueOnce(false)
    await user.click(material)
    expect(window.confirm).toHaveBeenLastCalledWith('Delete material "Scales" from Materials for Guitar? The original material will be kept.')
    expect(mocks.tables.sm_lesson_materials).toHaveLength(1)
    await user.click(material)
    await waitFor(() => expect(mocks.tables.sm_lesson_materials).toHaveLength(0))
    expect(mocks.tables.sm_teaching_materials).toHaveLength(1)
    expect(mocks.remove).not.toHaveBeenCalled()
  })

  it('searches and links multiple materials, opens each, and unlinks only the chosen one', async () => {
    mocks.tables.sm_teaching_materials = [
      { id: 'm1', title: 'Étude', pdf_path: 'u1/etude.pdf', tags: [] },
      { id: 'm2', title: 'Scales', pdf_path: 'u1/scales.pdf', tags: [] },
    ]
    const user = userEvent.setup()
    const rendered = render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    const search = await screen.findByRole('searchbox', { name: 'Search materials for guitar' })
    await user.type(search, 'etude')
    const result = within(screen.getByRole('group', { name: 'Materials for Guitar' })).getByRole('button', { name: 'Étude' })
    expect(fireEvent.pointerDown(result, { pointerType: 'touch' })).toBe(true)
    fireEvent.blur(search, { relatedTarget: null })
    fireEvent.click(result)
    await screen.findByRole('button', { name: 'Open material Étude' })
    await user.type(search, 'scales{Enter}')
    await screen.findByRole('button', { name: 'Open material Scales' })
    await user.click(screen.getByRole('button', { name: 'Open material Étude' }))
    expect(mocks.openMaterialPdf).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'm1', pdf_path: 'u1/etude.pdf' }), expect.any(Array))
    await user.click(screen.getByRole('button', { name: 'Open material Scales' }))
    expect(mocks.openMaterialPdf).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'm2', pdf_path: 'u1/scales.pdf' }), expect.any(Array))
    await user.click(screen.getByRole('button', { name: 'Delete material Étude' }))
    await waitFor(() => expect(mocks.tables.sm_lesson_materials).toEqual([{ lesson_id: 'l1', material_id: 'm2' }]))
    expect(mocks.remove).not.toHaveBeenCalled()
    rendered.unmount()
    render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    expect(await screen.findByRole('button', { name: 'Open material Scales' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Open material Étude' })).toBeNull()
  })

  it('shows an error and preserves the linked material when unlinking fails', async () => {
    mocks.tables.sm_teaching_materials = [{ id: 'm1', title: 'Scales', pdf_path: 'u1/scales.pdf', tags: [] }]
    mocks.tables.sm_lesson_materials = [{ lesson_id: 'l1', material_id: 'm1' }]
    mocks.fail = 'sm_lesson_materials:delete'
    const user = userEvent.setup()
    render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    await user.click(await screen.findByRole('button', { name: 'Delete material Scales' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Database unavailable')
    expect(screen.getByRole('button', { name: 'Open material Scales' })).toBeTruthy()
  })

  it('finds materials by tag when linking them to a lesson', async () => {
    mocks.tables.sm_teaching_materials = [
      { id: 'm1', title: 'Circle of fifths', pdf_path: 'u1/fifths.pdf', tags: ['harmony'] },
      { id: 'm2', title: 'Alternate picking', pdf_path: 'u1/picking.pdf', tags: ['technique'] },
    ]
    const user = userEvent.setup()
    render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    const search = await screen.findByRole('searchbox', { name: 'Search materials for guitar' })
    await user.type(search, 'harmony{Enter}')
    await screen.findByRole('button', { name: 'Open material Circle of fifths' })
    expect(mocks.tables.sm_lesson_materials).toEqual([{ lesson_id: 'l1', material_id: 'm1' }])
    expect(screen.queryByRole('button', { name: 'Open material Alternate picking' })).toBeNull()
  })

  it('does not discard unsaved notes when lesson switching is cancelled', async () => {
    mocks.tables.sm_lessons.push({ id: 'l2', lesson_date: '2026-11-11', title: 'Previous', notes: '' })
    vi.mocked(window.confirm).mockReturnValue(false)
    const user = userEvent.setup()
    render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    await user.type(await screen.findByLabelText('Notes (Markdown)'), 'Unsaved')
    await user.click(screen.getByRole('button', { name: /Previous/ }))
    expect((screen.getByLabelText('Notes (Markdown)') as HTMLTextAreaElement).value).toBe('Unsaved')
    expect(mocks.dirty).toHaveBeenLastCalledWith(true)
  })

  it('shows only the recent lessons by default and reveals the rest on demand', async () => {
    mocks.tables.sm_lessons = Array.from({ length: 15 }, (_, index) => ({
      id: `l${index + 1}`,
      lesson_date: `2026-12-${String(30 - index).padStart(2, '0')}`,
      title: `Lesson ${index + 1}`,
      notes: '',
    }))
    const user = userEvent.setup()
    render(<LessonsPage lib={lib} onDirtyChange={mocks.dirty} />)
    await screen.findByLabelText('Notes (Markdown)')
    // Only the 12 most recent lessons are shown; older ones are hidden behind "Show all".
    expect(screen.getAllByRole('button', { name: /Lesson \d/ })).toHaveLength(12)
    await user.click(screen.getByRole('button', { name: 'Show all (15)' }))
    expect(screen.getAllByRole('button', { name: /Lesson \d/ })).toHaveLength(15)
    expect(screen.getByRole('button', { name: 'Show recent (12)' })).toBeTruthy()
  })
})
