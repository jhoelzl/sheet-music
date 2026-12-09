import 'fake-indexeddb/auto'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MaterialsPage } from './MaterialsPage'
import { removeSetlistOffline, saveSetlistOffline } from '../lib/offlineFiles'

type Row = Record<string, unknown>
const mocks = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  fail: '',
  upload: vi.fn(),
  remove: vi.fn(),
  openMaterialPdf: vi.fn(),
  cleanupFiles: vi.fn(),
  preparePhoto: vi.fn(),
  photosToPdf: vi.fn(),
  scannerAvailable: vi.fn(),
  scanDocument: vi.fn(),
  holdMaterialSave: false,
}))
vi.mock('../lib/photoPdf', () => ({ preparePhoto: mocks.preparePhoto, photosToPdf: mocks.photosToPdf }))
vi.mock('../lib/documentScanner', () => ({ hasDocumentScanner: mocks.scannerAvailable, scanDocument: mocks.scanDocument }))

vi.mock('../supabase', () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    storage: { from: () => ({ upload: mocks.upload, remove: mocks.remove }) },
    from: (table: string) => {
      let action = 'select'
      let values: Row = {}
      let returning = false
      let ignoreDuplicates = false
      const filters: Record<string, unknown> = {}
      const execute = () => {
        if (mocks.fail === `${table}:${action}`) return { data: null, error: { message: 'Database unavailable', code: '23514' } }
        const rows = mocks.tables[table]
        const matches = (row: Row) => Object.entries(filters).every(([key, value]) => row[key] === value)
        if (action === 'insert') {
          if (ignoreDuplicates && rows.some((row) => row.id === values.id)) return { data: null, error: null }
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
        upsert: (row: Row) => { action = 'insert'; values = row; ignoreDuplicates = true; return query },
        update: (row: Row) => { action = 'update'; values = row; return query },
        delete: () => { action = 'delete'; return query },
        eq: (key: string, value: unknown) => { filters[key] = value; return query },
        single: async () => {
          const result = execute()
          return action === 'select' && Array.isArray(result.data) ? { ...result, data: result.data[0] ?? null } : result
        },
        maybeSingle: async () => {
          const result = execute()
          if (table === 'sm_teaching_materials' && action === 'insert' && mocks.holdMaterialSave) return new Promise<typeof result>(() => {})
          return result
        },
        then: (resolve: (result: ReturnType<typeof execute>) => unknown) => Promise.resolve(execute()).then(resolve),
      }
      return query
    },
  },
}))

const lib = { openMaterialPdf: mocks.openMaterialPdf, cleanupFiles: mocks.cleanupFiles }

const titleOrder = () => Array.from(document.querySelectorAll('.material-row')).map((row) => row.querySelector('.material-info .link')?.textContent)

describe('materials', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/?page=materials')
    mocks.scannerAvailable.mockReturnValue(false)
    mocks.tables = {
      sm_teaching_materials: [], sm_lesson_groups: [], sm_lessons: [],
      sm_lesson_materials: [], sm_material_groups: [],
    }
    mocks.fail = ''
    mocks.holdMaterialSave = false
    mocks.upload.mockResolvedValue({ error: null })
    mocks.remove.mockResolvedValue({ error: null })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
  })
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.clearAllMocks(); vi.unstubAllGlobals() })

  it('shows offline status and the storage key only for saved material', async () => {
    mocks.tables.sm_teaching_materials = [
      { id: 'm1', title: 'Scales', pdf_path: 'u1/scales.pdf', tags: [] },
      { id: 'm2', title: 'Chords', pdf_path: 'u1/chords.pdf', tags: [] },
    ]
    await saveSetlistOffline('material-test', ['u1/scales.pdf'], async () => new Blob(['score']), () => {})
    render(<MaterialsPage lib={lib} />)
    const saved = (await screen.findByRole('button', { name: 'Scales' })).closest('.material-row') as HTMLElement
    const unsaved = screen.getByRole('button', { name: 'Chords' }).closest('.material-row') as HTMLElement
    expect(await within(saved).findByRole('img', { name: 'Available offline' })).toBeTruthy()
    expect(within(saved).getByText('IndexedDB key: u1/scales.pdf')).toBeTruthy()
    expect(within(unsaved).queryByRole('img', { name: 'Available offline' })).toBeNull()
    await act(() => removeSetlistOffline('material-test'))
    await waitFor(() => expect(within(saved).queryByRole('img', { name: 'Available offline' })).toBeNull())
  })

  it('lists materials with their tags, groups and referencing lessons', async () => {
    mocks.tables.sm_lesson_groups = [{ id: 'g1', teacher_name: 'Alex', instrument: 'guitar' }]
    mocks.tables.sm_lessons = [{ id: 'l1', lesson_date: '2026-11-18', title: 'Guitar' }]
    mocks.tables.sm_teaching_materials = [{ id: 'm1', title: 'Scales', pdf_path: 'u1/scales.pdf', tags: ['technique'] }]
    mocks.tables.sm_lesson_materials = [{ lesson_id: 'l1', material_id: 'm1' }]
    mocks.tables.sm_material_groups = [{ material_id: 'm1', group_id: 'g1' }]
    render(<MaterialsPage lib={lib} />)
    expect(await screen.findByRole('button', { name: 'Scales' })).toBeTruthy()
    expect(screen.getByLabelText('Lessons using Scales').textContent).toContain('Guitar · 2026-11-18')
    const groupToggle = within(screen.getByRole('group', { name: 'Groups for Scales' })).getByRole('button', { name: 'Alex · guitar' })
    expect(groupToggle.getAttribute('aria-pressed')).toBe('true')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Scales' }))
    expect(mocks.openMaterialPdf).toHaveBeenCalledWith(expect.objectContaining({ title: 'Scales' }), expect.any(Array))
  })

  it('searches materials by title and by tag', async () => {
    mocks.tables.sm_teaching_materials = [
      { id: 'm1', title: 'Circle of fifths', pdf_path: 'u1/fifths.pdf', tags: ['harmony'] },
      { id: 'm2', title: 'Scales', pdf_path: 'u1/scales.pdf', tags: ['technique'] },
    ]
    const user = userEvent.setup()
    render(<MaterialsPage lib={lib} />)
    await screen.findByRole('button', { name: 'Scales' })
    const search = screen.getByRole('searchbox', { name: 'Search materials' })
    await user.type(search, 'harmony')
    expect(screen.getByRole('button', { name: 'Circle of fifths' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Scales' })).toBeNull()
    await user.clear(search)
    await user.type(search, 'scal')
    expect(screen.getByRole('button', { name: 'Scales' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Circle of fifths' })).toBeNull()
  })

  it('filters materials by tag and reports no matches', async () => {
    mocks.tables.sm_teaching_materials = [
      { id: 'm1', title: 'Scales', pdf_path: 'u1/scales.pdf', tags: ['technique'] },
      { id: 'm2', title: 'Chords', pdf_path: 'u1/chords.pdf', tags: ['harmony'] },
    ]
    const user = userEvent.setup()
    render(<MaterialsPage lib={lib} />)
    await screen.findByRole('button', { name: 'Scales' })
    await user.click(screen.getByRole('button', { name: '#technique' }))
    expect(screen.getByRole('button', { name: 'Scales' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Chords' })).toBeNull()
    await user.clear(screen.getByRole('searchbox', { name: 'Search materials' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search materials' }), 'nothing')
    expect(screen.getByText('No materials match these filters.')).toBeTruthy()
  })

  it('shows a group its materials plus shared ones and filters unassigned', async () => {
    mocks.tables.sm_lesson_groups = [
      { id: 'g1', teacher_name: 'Alex', instrument: 'guitar' },
      { id: 'g2', teacher_name: 'Blair', instrument: 'piano' },
    ]
    mocks.tables.sm_teaching_materials = [
      { id: 'm1', title: 'Shared', pdf_path: 'u1/shared.pdf', tags: [] },
      { id: 'm2', title: 'Guitar only', pdf_path: 'u1/guitar.pdf', tags: [] },
      { id: 'm3', title: 'Piano only', pdf_path: 'u1/piano.pdf', tags: [] },
    ]
    mocks.tables.sm_material_groups = [{ material_id: 'm2', group_id: 'g1' }, { material_id: 'm3', group_id: 'g2' }]
    const user = userEvent.setup()
    render(<MaterialsPage lib={lib} />)
    await screen.findByRole('button', { name: 'Shared' })
    await user.selectOptions(screen.getByLabelText('Show materials for'), 'g1')
    expect(screen.getByRole('button', { name: 'Shared' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Guitar only' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Piano only' })).toBeNull()
    expect(new URLSearchParams(window.location.search).get('materialGroup')).toBe('g1')
    await user.selectOptions(screen.getByLabelText('Show materials for'), 'unassigned')
    expect(screen.getByRole('button', { name: 'Shared' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Guitar only' })).toBeNull()
  })

  it('associates and unassociates a material with a group', async () => {
    mocks.tables.sm_lesson_groups = [{ id: 'g1', teacher_name: 'Alex', instrument: 'guitar' }]
    mocks.tables.sm_teaching_materials = [{ id: 'm1', title: 'Scales', pdf_path: 'u1/scales.pdf', tags: [] }]
    const user = userEvent.setup()
    render(<MaterialsPage lib={lib} />)
    const toggle = within(await screen.findByRole('group', { name: 'Groups for Scales' })).getByRole('button', { name: 'Alex · guitar' })
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    await user.click(toggle)
    await waitFor(() => expect(mocks.tables.sm_material_groups).toEqual([{ material_id: 'm1', group_id: 'g1' }]))
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    await user.click(toggle)
    await waitFor(() => expect(mocks.tables.sm_material_groups).toEqual([]))
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
  })

  it('sorts by title or by recently opened', async () => {
    mocks.tables.sm_teaching_materials = [
      { id: 'm1', title: 'Alpha', pdf_path: 'u1/a.pdf', tags: [], last_opened_at: '2026-01-01T00:00:00Z' },
      { id: 'm2', title: 'Zeta', pdf_path: 'u1/z.pdf', tags: [], last_opened_at: '2026-02-01T00:00:00Z' },
    ]
    const user = userEvent.setup()
    render(<MaterialsPage lib={lib} />)
    await screen.findByRole('button', { name: 'Alpha' })
    expect(titleOrder()).toEqual(['Alpha', 'Zeta'])
    await user.selectOptions(screen.getByLabelText('Sort by'), 'recent')
    expect(titleOrder()).toEqual(['Zeta', 'Alpha'])
  })

  it('records a material as recently opened', async () => {
    mocks.tables.sm_teaching_materials = [{ id: 'm1', title: 'Scales', pdf_path: 'u1/scales.pdf', tags: [] }]
    const user = userEvent.setup()
    render(<MaterialsPage lib={lib} />)
    await user.click(await screen.findByRole('button', { name: 'Scales' }))
    expect(mocks.openMaterialPdf).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1' }), expect.any(Array))
    await user.selectOptions(screen.getByLabelText('Sort by'), 'recent')
    expect(titleOrder()).toEqual(['Scales'])
  })

  it('browses the filtered materials', async () => {
    const materials = [
      { id: 'm1', title: 'Arpeggios', pdf_path: 'u1/arpeggios.pdf', tags: ['technique'] },
      { id: 'm2', title: 'Chords', pdf_path: 'u1/chords.pdf', tags: ['harmony'] },
      { id: 'm3', title: 'Scales', pdf_path: 'u1/scales.pdf', tags: ['technique'] },
    ]
    mocks.tables.sm_teaching_materials = materials
    const user = userEvent.setup()
    render(<MaterialsPage lib={lib} />)
    await screen.findByRole('button', { name: 'Scales' })
    await user.click(screen.getByRole('button', { name: '#technique' }))
    await user.click(screen.getByRole('button', { name: 'Browse materials' }))
    expect(mocks.openMaterialPdf).toHaveBeenLastCalledWith(materials[0], [materials[0], materials[2]])
  })

  it('uploads a material and confirms it', async () => {
    const user = userEvent.setup()
    render(<MaterialsPage lib={lib} />)
    await user.click(await screen.findByRole('button', { name: '+ Add material' }))
    await user.type(screen.getByLabelText('Material title'), 'Chord concepts')
    await user.upload(screen.getByLabelText('PDF file'), new File(['pdf'], 'chords.pdf', { type: 'application/pdf' }))
    await user.click(screen.getByRole('button', { name: 'Upload PDF' }))
    expect((await screen.findByRole('status')).textContent).toContain('Uploaded “Chord concepts”')
    expect(mocks.upload.mock.calls[0][0]).toMatch(/^u1\/materials\/.+\.pdf$/)
    expect(await screen.findByRole('group', { name: 'Tags for Chord concepts' })).toBeTruthy()
  })

  it('uploads camera photos as a teaching material PDF', async () => {
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: vi.fn(() => 'blob:photo'), revokeObjectURL: vi.fn() }))
    const pdf = new File(['pdf'], 'camera-scan.pdf', { type: 'application/pdf' })
    mocks.preparePhoto.mockResolvedValueOnce({ id: 'one', jpeg: new Blob(['jpeg']), width: 10, height: 20 })
    mocks.photosToPdf.mockResolvedValueOnce(pdf)
    const user = userEvent.setup()
    render(<MaterialsPage lib={lib} />)
    await user.click(await screen.findByRole('button', { name: '+ Add material' }))
    await user.type(screen.getByLabelText('Material title'), 'Camera material')
    fireEvent.change(screen.getByLabelText('Camera photo'), { target: { files: [new File(['photo'], 'one.jpg', { type: 'image/jpeg' })] } })
    await screen.findByText('1 photo in PDF')
    await user.click(screen.getByRole('button', { name: 'Upload PDF' }))
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledWith(expect.stringMatching(/\/materials\/.*\.pdf$/), pdf, { contentType: 'application/pdf', upsert: true }))
    expect(await screen.findByRole('button', { name: 'Delete teaching material Camera material' })).toBeTruthy()
  })

  it('shows upload progress and confirms a scanned material even when it is filtered out', async () => {
    mocks.scannerAvailable.mockReturnValue(true)
    mocks.tables.sm_teaching_materials = [{ id: 'm1', title: 'Scales', pdf_path: 'u1/scales.pdf', tags: ['technique'] }]
    const pdf = new File(['%PDF-'], 'document-scan.pdf', { type: 'application/pdf' })
    mocks.scanDocument.mockResolvedValueOnce(pdf)
    let finishUpload!: (result: { error: null }) => void
    mocks.upload.mockReturnValueOnce(new Promise((resolve) => { finishUpload = resolve }))
    const user = userEvent.setup()
    render(<MaterialsPage lib={lib} />)
    await user.click(await screen.findByRole('button', { name: '+ Add material' }))
    await user.type(screen.getByLabelText('Material title'), 'Scanned material')
    await user.click(screen.getByRole('button', { name: '#technique', pressed: false }))
    await user.click(screen.getByRole('button', { name: 'Scan document' }))
    await screen.findByText('document-scan.pdf')
    await user.click(screen.getByRole('button', { name: 'Upload PDF' }))
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledWith(expect.stringMatching(/\/materials\/.*\.pdf$/), pdf, { contentType: 'application/pdf', upsert: true }))
    await act(async () => { finishUpload({ error: null }) })
    expect((await screen.findByRole('status')).textContent).toContain('Uploaded “Scanned material”. Hidden by the current filters.')
    await user.click(screen.getByRole('button', { name: 'Open material' }))
    expect(mocks.openMaterialPdf).toHaveBeenCalledWith(expect.objectContaining({ title: 'Scanned material' }), expect.arrayContaining([expect.objectContaining({ title: 'Scales' })]))
  })

  it('keeps a scanned material and its upload identity on failure and retry', async () => {
    mocks.scannerAvailable.mockReturnValue(true)
    const pdf = new File(['%PDF-'], 'document-scan.pdf', { type: 'application/pdf' })
    mocks.scanDocument.mockResolvedValueOnce(pdf)
    let finish!: (result: { error: { message: string } }) => void
    mocks.upload.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
    const user = userEvent.setup()
    render(<MaterialsPage lib={lib} />)
    await user.click(await screen.findByRole('button', { name: '+ Add material' }))
    await user.type(screen.getByLabelText('Material title'), 'Scanned material')
    await user.click(screen.getByRole('button', { name: 'Scan document' }))
    await screen.findByText('document-scan.pdf')
    await user.click(screen.getByRole('button', { name: 'Upload PDF' }))
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledOnce())
    await act(async () => finish({ error: { message: 'Connection lost' } }))
    expect((await screen.findByRole('alert')).textContent).toContain('Connection lost')
    const firstPath = mocks.upload.mock.calls[0][0]
    await user.click(screen.getByRole('button', { name: 'Retry upload' }))
    expect((await screen.findByRole('status')).textContent).toContain('Uploaded “Scanned material”')
    expect(mocks.upload.mock.calls[1][0]).toBe(firstPath)
    expect(mocks.scanDocument).toHaveBeenCalledOnce()
    expect(mocks.tables.sm_teaching_materials).toHaveLength(1)
  })

  it('only discards a new material after confirming cancellation', async () => {
    const user = userEvent.setup()
    render(<MaterialsPage lib={lib} />)
    await user.click(await screen.findByRole('button', { name: '+ Add material' }))
    await user.type(screen.getByLabelText('Material title'), 'Draft')
    await user.upload(screen.getByLabelText('PDF file'), new File(['pdf'], 'draft.pdf', { type: 'application/pdf' }))
    vi.mocked(window.confirm).mockReturnValueOnce(false)
    await user.click(within(screen.getByRole('form', { name: 'Add teaching material' })).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByLabelText('Material title')).toHaveProperty('value', 'Draft')
    await user.click(within(screen.getByRole('form', { name: 'Add teaching material' })).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('form', { name: 'Add teaching material' })).toBeNull()
  })

  it('retries an unconfirmed database save without creating a duplicate material', async () => {
    const user = userEvent.setup()
    render(<MaterialsPage lib={lib} />)
    await user.click(await screen.findByRole('button', { name: '+ Add material' }))
    await user.type(screen.getByLabelText('Material title'), 'Theory')
    await user.upload(screen.getByLabelText('PDF file'), new File(['pdf'], 'theory.pdf', { type: 'application/pdf' }))
    mocks.holdMaterialSave = true
    vi.useFakeTimers()
    await act(async () => {
      fireEvent.submit(screen.getByLabelText('Material title').closest('form')!)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(mocks.tables.sm_teaching_materials).toHaveLength(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(90_000) })
    vi.useRealTimers()
    expect(screen.getByRole('alert').textContent).toContain('timed out')
    mocks.holdMaterialSave = false
    await user.click(screen.getByRole('button', { name: 'Retry upload' }))
    expect((await screen.findByRole('status')).textContent).toContain('Uploaded “Theory”')
    expect(mocks.tables.sm_teaching_materials).toHaveLength(1)
    expect(mocks.upload.mock.calls[0][0]).toBe(mocks.upload.mock.calls[1][0])
  })

  it('removes an uploaded PDF if its database record fails', async () => {
    mocks.fail = 'sm_teaching_materials:insert'
    const user = userEvent.setup()
    render(<MaterialsPage lib={lib} />)
    await user.click(await screen.findByRole('button', { name: '+ Add material' }))
    await user.type(screen.getByLabelText('Material title'), 'Theory')
    await user.upload(screen.getByLabelText('PDF file'), new File(['pdf'], 'theory.pdf', { type: 'application/pdf' }))
    await user.click(screen.getByRole('button', { name: 'Upload PDF' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Database unavailable')
    expect(mocks.remove).toHaveBeenCalledWith([mocks.upload.mock.calls[0][0]])
    expect(mocks.tables.sm_teaching_materials).toHaveLength(0)
    mocks.fail = ''
    await user.click(screen.getByRole('button', { name: 'Retry upload' }))
    expect((await screen.findByRole('status')).textContent).toContain('Uploaded “Theory”')
  })

  it('uses a new storage path if cleanup after a failed save is unconfirmed', async () => {
    mocks.fail = 'sm_teaching_materials:insert'
    mocks.remove.mockResolvedValueOnce({ error: { message: 'Cleanup unavailable' } })
    const user = userEvent.setup()
    render(<MaterialsPage lib={lib} />)
    await user.click(await screen.findByRole('button', { name: '+ Add material' }))
    await user.type(screen.getByLabelText('Material title'), 'Theory')
    await user.upload(screen.getByLabelText('PDF file'), new File(['pdf'], 'theory.pdf', { type: 'application/pdf' }))
    await user.click(screen.getByRole('button', { name: 'Upload PDF' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Cleanup could not be confirmed')
    const oldPath = mocks.upload.mock.calls[0][0]
    mocks.fail = ''
    await user.click(screen.getByRole('button', { name: 'Retry upload' }))
    expect((await screen.findByRole('status')).textContent).toContain('Uploaded “Theory”')
    expect(mocks.upload.mock.calls[1][0]).not.toBe(oldPath)
  })

  it('renames a material without changing its PDF, tags or links', async () => {
    mocks.tables.sm_teaching_materials = [{ id: 'm1', title: 'Scales', pdf_path: 'u1/scales.pdf', tags: ['technique'] }]
    mocks.tables.sm_material_groups = [{ material_id: 'm1', group_id: 'g1' }]
    mocks.tables.sm_lesson_groups = [{ id: 'g1', teacher_name: 'Alex', instrument: 'guitar' }]
    const user = userEvent.setup()
    const rendered = render(<MaterialsPage lib={lib} />)
    await user.click(await screen.findByRole('button', { name: 'Rename teaching material Scales' }))
    const input = screen.getByRole('textbox', { name: 'New name for Scales' })
    await user.clear(input)
    await user.type(input, '  Arpeggios  ')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByRole('button', { name: 'Rename teaching material Arpeggios' })
    expect(mocks.tables.sm_teaching_materials[0]).toEqual({ id: 'm1', title: 'Arpeggios', pdf_path: 'u1/scales.pdf', tags: ['technique'] })
    expect(mocks.tables.sm_material_groups).toEqual([{ material_id: 'm1', group_id: 'g1' }])
    rendered.unmount()
    render(<MaterialsPage lib={lib} />)
    expect(await screen.findByRole('button', { name: 'Arpeggios' })).toBeTruthy()
  })

  it('rejects blank material names and keeps a failed rename for retry', async () => {
    mocks.tables.sm_teaching_materials = [{ id: 'm1', title: 'Scales', pdf_path: 'u1/scales.pdf', tags: [] }]
    mocks.fail = 'sm_teaching_materials:update'
    const user = userEvent.setup()
    render(<MaterialsPage lib={lib} />)
    await user.click(await screen.findByRole('button', { name: 'Rename teaching material Scales' }))
    const input = screen.getByRole('textbox', { name: 'New name for Scales' })
    await user.clear(input)
    await user.type(input, '   ')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect((screen.getByRole('alert')).textContent).toContain('Enter a material title')
    mocks.fail = ''
    await user.clear(input)
    await user.type(input, 'Arpeggios')
    mocks.fail = 'sm_teaching_materials:update'
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Database unavailable')
    expect(input).toHaveProperty('value', 'Arpeggios')
    mocks.fail = ''
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('button', { name: 'Rename teaching material Arpeggios' })).toBeTruthy()
  })

  it('edits tags on existing materials and filters the library', async () => {
    mocks.tables.sm_teaching_materials = [
      { id: 'm1', title: 'Scales', pdf_path: 'u1/scales.pdf', tags: [] },
      { id: 'm2', title: 'Chords', pdf_path: 'u1/chords.pdf', tags: ['harmony'] },
    ]
    const user = userEvent.setup()
    const rendered = render(<MaterialsPage lib={lib} />)
    const scales = await screen.findByRole('group', { name: 'Tags for Scales' })
    await user.type(within(scales).getByRole('combobox', { name: 'Add tag' }), 'Technique{Enter}')
    await waitFor(() => expect(mocks.tables.sm_teaching_materials[0].tags).toEqual(['technique']))
    await user.click(within(screen.getByRole('group', { name: 'Filter teaching materials by tag' })).getByRole('button', { name: '#technique' }))
    expect(screen.getByRole('button', { name: 'Scales' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Chords' })).toBeNull()
    rendered.unmount()
    render(<MaterialsPage lib={lib} />)
    expect(await screen.findByRole('group', { name: 'Tags for Scales' })).toBeTruthy()
  })

  it('reports failed tag updates and keeps the previously saved tags', async () => {
    mocks.tables.sm_teaching_materials = [{ id: 'm1', title: 'Scales', pdf_path: 'u1/scales.pdf', tags: ['technique'] }]
    mocks.fail = 'sm_teaching_materials:update'
    const user = userEvent.setup()
    render(<MaterialsPage lib={lib} />)
    const group = await screen.findByRole('group', { name: 'Tags for Scales' })
    await user.click(within(group).getByRole('button', { name: 'Delete tag technique' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Database unavailable')
    expect(within(group).getByRole('button', { name: 'Delete tag technique' })).toBeTruthy()
    expect(mocks.tables.sm_teaching_materials[0].tags).toEqual(['technique'])
  })

  it('asks before deleting teaching material and preserves it when cancelled', async () => {
    mocks.tables.sm_teaching_materials = [{ id: 'm1', title: 'Scales', pdf_path: 'u1/scales.pdf', tags: [] }]
    mocks.tables.sm_lesson_materials = [{ lesson_id: 'l1', material_id: 'm1' }]
    const user = userEvent.setup()
    render(<MaterialsPage lib={lib} />)
    const remove = await screen.findByRole('button', { name: 'Delete teaching material Scales' })
    vi.mocked(window.confirm).mockReturnValueOnce(false)
    await user.click(remove)
    expect(window.confirm).toHaveBeenCalledWith('Delete teaching material "Scales"? Its PDF and links to all lessons and groups will also be deleted.')
    expect(mocks.tables.sm_teaching_materials).toHaveLength(1)
    expect(mocks.remove).not.toHaveBeenCalled()
    await user.click(remove)
    await waitFor(() => expect(mocks.tables.sm_teaching_materials).toHaveLength(0))
    expect(mocks.cleanupFiles).toHaveBeenCalledWith(['u1/scales.pdf'])
  })
})
