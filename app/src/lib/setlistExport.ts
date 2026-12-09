import { exportFile } from './exportFile'

export type SetlistExport = {
  name: string
  date: string | null
  time: string | null
  entries: { title: string; details: string; comment: string | null; placeholder: boolean }[]
}

function escapeMarkdown(value: string): string {
  return value.replace(/[\\`*_{}[\]<>#!|]/g, '\\$&').replace(/\r?\n/g, ' ')
}

function schedule(setlist: SetlistExport): string {
  return [setlist.date, setlist.date && setlist.time?.slice(0, 5)].filter(Boolean).join(' · ')
}

export function setlistMarkdown(setlist: SetlistExport): string {
  const lines = [`# ${escapeMarkdown(setlist.name)}`, '']
  const when = schedule(setlist)
  if (when) lines.push(`${escapeMarkdown(when)}`, '')
  let number = 0
  for (const entry of setlist.entries) {
    const heading = entry.placeholder ? `${escapeMarkdown(entry.title)} (placeholder)` : `${++number}. ${escapeMarkdown(entry.title)}`
    lines.push(`## ${heading}`, '')
    if (entry.details) lines.push(escapeMarkdown(entry.details), '')
    if (entry.comment) {
      lines.push(...entry.comment.replace(/\r\n?/g, '\n').split('\n').map((line) => line ? `> ${line}` : '>'), '')
    }
  }
  return `${lines.join('\n')}\n`
}

function filename(name: string, extension: string): string {
  const safe = Array.from(name, (char) => char.charCodeAt(0) < 32 ? ' ' : char).join('')
    .replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100)
  return `${safe || 'setlist'}.${extension}`
}

export async function downloadSetlistMarkdown(setlist: SetlistExport): Promise<void> {
  await exportFile(new Blob([setlistMarkdown(setlist)], { type: 'text/markdown;charset=utf-8' }), filename(setlist.name, 'md'))
}

export async function createSetlistPdf(setlist: SetlistExport): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib')
  const pdf = await PDFDocument.create()
  const width = 595
  const height = 842
  const margin = 48
  const scale = 2
  const canvas = document.createElement('canvas')
  canvas.width = width * scale
  canvas.height = height * scale
  const context = canvas.getContext('2d')
  if (!context) throw new Error('This device could not prepare the PDF.')
  context.scale(scale, scale)
  let y = margin
  const resetPage = () => {
    context.fillStyle = '#fff'
    context.fillRect(0, 0, width, height)
    y = margin
  }
  const savePage = async () => {
    const image = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not render the PDF page.')), 'image/png'))
    const embedded = await pdf.embedPng(await image.arrayBuffer())
    pdf.addPage([width, height]).drawImage(embedded, { x: 0, y: 0, width, height })
    resetPage()
  }
  const line = async (text: string, font: string, color: string, indent = 0) => {
    context.font = font
    const available = width - 2 * margin - indent
    const size = Number.parseInt(font.match(/\d+/)?.[0] ?? '12', 10)
    const lineHeight = size * 1.45
    for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
      let chunk = ''
      for (const character of Array.from(raw)) {
        if (chunk && context.measureText(chunk + character).width > available) {
          const breakAt = chunk.lastIndexOf(' ')
          const overflow = breakAt > 0 ? chunk.slice(breakAt + 1) : ''
          if (breakAt > 0) chunk = chunk.slice(0, breakAt)
          if (y + lineHeight > height - margin) await savePage()
          context.font = font
          context.fillStyle = color
          context.fillText(chunk, margin + indent, y)
          y += lineHeight
          chunk = overflow
        }
        chunk += character
      }
      if (y + lineHeight > height - margin) await savePage()
      context.font = font
      context.fillStyle = color
      if (chunk) context.fillText(chunk, margin + indent, y)
      y += lineHeight
    }
  }
  resetPage()
  context.textBaseline = 'top'
  await line(setlist.name, 'bold 22px sans-serif', '#111')
  const when = schedule(setlist)
  if (when) await line(when, '12px sans-serif', '#555')
  y += 14
  let number = 0
  for (const entry of setlist.entries) {
    const heading = entry.placeholder ? `${entry.title} (placeholder)` : `${++number}. ${entry.title}`
    await line(heading, 'bold 15px sans-serif', '#111')
    if (entry.details) await line(entry.details, '12px sans-serif', '#555', 16)
    if (entry.comment) await line(entry.comment, '12px sans-serif', '#222', 16)
    y += 12
  }
  await savePage()
  return pdf.save()
}

export async function downloadSetlistPdf(setlist: SetlistExport): Promise<void> {
  const bytes = await createSetlistPdf(setlist)
  await exportFile(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), filename(setlist.name, 'pdf'))
}
