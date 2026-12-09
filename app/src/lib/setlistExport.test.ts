import { PDFDocument } from 'pdf-lib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSetlistPdf, downloadSetlistMarkdown, downloadSetlistScores, downloadSetlistPdf, setlistMarkdown } from './setlistExport'
import type { SetlistExport } from './setlistExport'
import * as exportFiles from './exportFile'

const setlist: SetlistExport = {
  name: 'Gig #1',
  date: '2026-12-10',
  time: '19:30:00',
  entries: [
    { title: 'Moanin’', details: 'Bobby Timmons · Key: F minor', comment: '**Intro**\n- Guitar\n- Piano', placeholder: false },
    { title: 'Break', details: '', comment: 'Announce the band', placeholder: true },
    { title: '你好', details: '', comment: null, placeholder: false },
  ],
}

afterEach(() => vi.restoreAllMocks())

describe('setlist export', () => {
  it('preserves order, placeholder notes, numbering and Markdown formatting', () => {
    expect(setlistMarkdown(setlist)).toBe(
      '# Gig \\#1\n\n2026-12-10 · 19:30\n\n' +
      '## 1. Moanin’\n\nBobby Timmons · Key: F minor\n\n> **Intro**\n> - Guitar\n> - Piano\n\n' +
      '## Break (placeholder)\n\n> Announce the band\n\n' +
      '## 2. 你好\n\n',
    )
  })

  it('exports Markdown with the correct filename and type', async () => {
    const exportFile = vi.spyOn(exportFiles, 'exportFile').mockResolvedValue()
    await downloadSetlistMarkdown(setlist)
    expect(exportFile).toHaveBeenCalledWith(expect.objectContaining({ type: 'text/markdown;charset=utf-8' }), 'Gig #1.md')
  })

  it('creates a multipage PDF with Unicode, wrapped long notes and placeholders', async () => {
    const fillText = vi.fn()
    const context = {
      scale: vi.fn(), fillRect: vi.fn(), fillText,
      measureText: (text: string) => ({ width: Array.from(text).length * 8 }),
      font: '', fillStyle: '', textBaseline: '',
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D)
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII='), (char) => char.charCodeAt(0))
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      callback({ arrayBuffer: async () => png.buffer } as Blob)
    })
    const manyLines = Array.from({ length: 60 }, (_, i) => `Line ${i + 1}`).join('\n')
    const pdf = await createSetlistPdf({
      ...setlist,
      entries: [...setlist.entries, { title: 'Encore', details: '', comment: `長い${'x'.repeat(150)}\n${manyLines}`, placeholder: true }],
    })
    expect((await PDFDocument.load(pdf)).getPageCount()).toBeGreaterThan(1)
    const drawn = fillText.mock.calls.map(([text]) => String(text))
    expect(drawn).toContain('1. Moanin’')
    expect(drawn).toContain('Bobby Timmons · Key: F minor')
    expect(drawn).toContain('Break (placeholder)')
    expect(drawn).toContain('Announce the band')
    expect(drawn).toContain('2. 你好')
    expect(drawn).toContain('Line 60')
    expect(drawn.some((text) => text.startsWith('長い'))).toBe(true)
    expect(drawn.filter((text) => text.includes('x')).length).toBeGreaterThan(1)
    const exportFile = vi.spyOn(exportFiles, 'exportFile').mockResolvedValue()
    await downloadSetlistPdf(setlist)
    expect(exportFile).toHaveBeenCalledWith(expect.objectContaining({ type: 'application/pdf' }), 'Gig #1.pdf')
  })

  it('reports an unavailable PDF renderer', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    await expect(createSetlistPdf(setlist)).rejects.toThrow('This device could not prepare the PDF.')
  })
})

describe('setlist score export', () => {
  it('zips the chosen PDFs in setlist order and reports missing ones', async () => {
    const share = vi.spyOn(exportFiles, 'exportFile').mockResolvedValue()
    const result = await downloadSetlistScores('Gig #1', [
      { title: 'Moanin’', pdfPath: 'a.pdf' },
      { title: 'Gone', pdfPath: 'gone.pdf' },
      { title: 'A/B', pdfPath: 'b.pdf' },
    ], async (path) => path === 'gone.pdf' ? null : new Blob([path]))
    expect(result).toEqual({ included: 2, missing: 1 })
    const [blob, name] = share.mock.calls[0]
    expect(name).toBe('Gig #1 scores.zip')
    const text = new TextDecoder().decode(await blob.arrayBuffer())
    expect(text).toContain('01 - Moanin’.pdf')
    expect(text).toContain('03 - A B.pdf')
  })

  it('uses the real file type for image scores', async () => {
    const share = vi.spyOn(exportFiles, 'exportFile').mockResolvedValue()
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0])
    await downloadSetlistScores('x', [
      { title: 'Leaves', pdfPath: 'p' }, { title: 'Bells', pdfPath: 'j' }, { title: 'Doc', pdfPath: 'd' },
    ], async (path) => new Blob([path === 'p' ? png : path === 'j' ? jpg : '%PDF-1.7']))
    const text = new TextDecoder().decode(await share.mock.calls[0][0].arrayBuffer())
    expect(text).toContain('01 - Leaves.png')
    expect(text).toContain('02 - Bells.jpg')
    expect(text).toContain('03 - Doc.pdf')
  })

  it('fails when nothing can be included', async () => {
    await expect(downloadSetlistScores('x', [{ title: 'T', pdfPath: null }], async () => null)).rejects.toThrow('No score PDFs')
  })
})
