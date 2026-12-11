import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { OFFLINE_WRITE_MESSAGE } from '../lib/offlineFetch'
import { isConnectionFailure, loadSharedFile, loadSharedList, saveSharedFile, saveSharedList } from '../lib/sharedOffline'
import { sharedStorageClient } from '../supabase'
import { PDF_STORAGE_BUCKET } from '../config'
import { exportFile } from '../lib/exportFile'
import { downloadSetlistMarkdown, downloadSetlistPdf, downloadSetlistScores, scoreExtension } from '../lib/setlistExport'
import { backingTrackLabel, fetchLinkTitle, isBackingTrack, LINK_TYPES, linkLabel, safeUrl } from '../lib/links'
import { offlineGet, offlinePut } from '../lib/offlineStore'
import { PauseIcon } from './icons'
import { ShareQr } from './ShareQr'
import { SetlistComment } from './SetlistComment'
import { DeleteButton } from './DeleteButton'
import { SharedSetlistHistory } from './SharedSetlistHistory'
import { SetlistPlayer } from './SetlistPlayer'
import type { PlayerEntry } from './SetlistPlayer'
import type { Piece, PieceLink, PieceScore } from '../supabase'
import { MusicIcon, ArrowDownIcon, ArrowUpIcon, ChevronLeftIcon, DownloadIcon, GripIcon, HistoryIcon, ListIcon, PlayIcon, PlusIcon, ShareIcon } from './icons'
import { useDragReorder } from '../hooks/useDragReorder'
import { LinkGroups } from './LinkGroups'

type Entry = { id: string; title: string; is_placeholder?: boolean; comment: string | null; musical_key: string | null; score_path: string | null; composers?: string[]; links?: PieceLink[] }
type SharedList = { name: string; archived: boolean; entries: Entry[] }

function SharedLink({ link, links, token, onFound }: { link: PieceLink; links: PieceLink[]; token: string; onFound: (url: string, title: string) => void }) {
  const [unavailable, setUnavailable] = useState(false)
  const href = safeUrl(link.url)
  const { url, type, title } = link
  useEffect(() => {
    if (title?.trim() || (type !== 'youtube' && type !== 'spotify')) return
    let active = true
    const key = `shared-link-title:${token}:${url}`
    void (async () => {
      let cached: string | undefined
      try { cached = await offlineGet<string>('api', key) } catch (error) { console.warn('Could not read cached link title', error) }
      if (cached) { if (active) onFound(url, cached); return }
      try {
        const found = await fetchLinkTitle({ url, type })
        if (active) onFound(url, found)
        try { await offlinePut('api', key, found) } catch (error) { console.warn('Could not cache link title', error) }
      } catch {
        if (active) setUnavailable(true)
      }
    })()
    return () => { active = false }
  }, [url, type, title, token, onFound])
  if (!href || !LINK_TYPES[link.type]) return null
  const label = linkLabel(link, links)
  return <span className={`link-chip ${link.type}`}>
    <a href={href} target="_blank" rel="noopener noreferrer" aria-label={label} title={unavailable ? `Title unavailable: ${href}` : label}>
      {LINK_TYPES[link.type].glyph}<span>{isBackingTrack(link) ? backingTrackLabel(link, links) : label}</span>
    </a>
  </span>
}

function SharedLinks({ entry, token }: { entry: Entry; token: string }) {
  const [titles, setTitles] = useState<Record<string, string>>({})
  const [open, setOpen] = useState(false)
  const linksId = useId()
  const onFound = useCallback((url: string, title: string) => {
    setTitles((current) => current[url] === title ? current : { ...current, [url]: title })
  }, [])
  const links = (entry.links ?? []).map((link) => link.title?.trim() || !titles[link.url] ? link : { ...link, title: titles[link.url] })
  const count = links.filter((link) => safeUrl(link.url) && LINK_TYPES[link.type]).length
  if (!count) return null
  const label = `${count} ${count === 1 ? 'link' : 'links'}`
  return <div className="shared-tune-links">
    <button type="button" className="shared-links-toggle" aria-label={`${label} for ${entry.title}`}
      aria-expanded={open} aria-controls={linksId} onClick={() => setOpen((current) => !current)}>{label}</button>
    <div id={linksId} hidden={!open}>
      <LinkGroups title={entry.title} links={links}
        renderLink={(link, all) => <SharedLink link={link} links={all} token={token} onFound={onFound} />} />
    </div>
  </div>
}

export function SharedSetlistPage({ token, onBackToLibrary }: { token: string; onBackToLibrary?: () => void }) {
  const [list, setList] = useState<SharedList | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [placeholder, setPlaceholder] = useState('')
  const [downloading, setDownloading] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [view, setView] = useState<'list' | 'history' | 'export' | 'share'>('list')
  const [changedNotice, setChangedNotice] = useState(false)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const busyRef = useRef(false)
  const listRef = useRef<HTMLOListElement>(null)
  const objectUrls = useRef(new Map<string, string>())
  useEffect(() => {
    const urls = objectUrls.current
    return () => { urls.forEach((url) => URL.revokeObjectURL(url)); urls.clear() }
  }, [])
  const fetchScore = useCallback(async (path: string): Promise<Blob> => {
    const saved = await loadSharedFile(token, path)
    if (saved) return saved
    const { data, error: failure } = await sharedStorageClient(token).storage.from(PDF_STORAGE_BUCKET).download(path)
    if (failure) throw failure
    if (!data) throw new Error('The score could not be opened.')
    await saveSharedFile(token, path, data)
    return data
  }, [token])
  const scoreUrl = useCallback(async (score: PieceScore) => {
    const cached = objectUrls.current.get(score.pdf_path)
    if (cached) return cached
    const url = URL.createObjectURL(await fetchScore(score.pdf_path))
    objectUrls.current.set(score.pdf_path, url)
    return url
  }, [fetchScore])
  const load = useCallback(async () => {
    const { data, error: failure } = await sharedStorageClient(token).rpc('sm_shared_setlist', { share_token: token })
    if (failure) {
      const saved = isConnectionFailure(failure.message) ? await loadSharedList<SharedList>(token) : null
      if (!saved) { setError(failure.message); return false }
      setList(saved.list)
      setSavedAt(saved.savedAt)
      setError('')
      return true
    }
    const fresh = data as SharedList
    setList(fresh)
    setSavedAt(null)
    setError('')
    void saveSharedList(token, fresh)
    // Keep every score on the device so the setlist can be played without a connection.
    void (async () => {
      for (const entry of fresh.entries) {
        if (!entry.score_path || await loadSharedFile(token, entry.score_path)) continue
        try { await fetchScore(entry.score_path) } catch { return }
      }
    })()
    return true
  }, [token, fetchScore])

  useEffect(() => { void load() }, [load])

  // Poll for edits made by others; the shared client is anonymous, so there is no realtime channel.
  const listJson = useRef('')
  useEffect(() => { listJson.current = list ? JSON.stringify(list) : '' }, [list])
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden' || busyRef.current || !listJson.current) return
      void (async () => {
        const { data, error: failure } = await sharedStorageClient(token).rpc('sm_shared_setlist', { share_token: token })
        if (failure || busyRef.current || JSON.stringify(data) === listJson.current) return
        setList(data as SharedList)
        setSavedAt(null)
        setChangedNotice(true)
        void saveSharedList(token, data as SharedList)
      })()
    }, 15000)
    return () => window.clearInterval(timer)
  }, [token])

  const edit = async (args: { action: string; entry_id?: string; other_id?: string; value?: string | null }) => {
    if (busyRef.current) return false
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      const { error: failure } = await sharedStorageClient(token).rpc('sm_shared_setlist_edit', { share_token: token, ...args })
      if (failure) { setError(isConnectionFailure(failure.message) ? OFFLINE_WRITE_MESSAGE : failure.message); return false }
      await load()
      return true
    } finally { busyRef.current = false; setBusy(false) }
  }
  const reorderable = Boolean(list) && !list?.archived && !busy && savedAt === null && (list?.entries.length ?? 0) > 1
  const dragging = useDragReorder(listRef, reorderable, (from, to) => {
    const entry = list?.entries[from]
    if (entry) void edit({ action: 'move', entry_id: entry.id, value: String(to) })
  })
  const moveByKey = (index: number, delta: number) => {
    const entry = list?.entries[index]
    if (entry && reorderable) void edit({ action: 'move', entry_id: entry.id, value: String(index + delta) })
  }
  const addPlaceholder = (event: FormEvent) => {
    event.preventDefault()
    if (!placeholder.trim()) return
    void edit({ action: 'placeholder', value: placeholder }).then((success) => { if (success) setPlaceholder('') })
  }

  const [copied, setCopied] = useState(false)
  const shareUrl = (() => { const link = new URL(window.location.href); link.search = ''; link.hash = `share=${token}`; return link.toString() })()
  const copyLink = async () => {
    try { await navigator.clipboard.writeText(shareUrl); setCopied(true) }
    catch { setError('Could not copy the link. Select and copy it manually instead.') }
  }

  const exportSetlist = async (format: 'pdf' | 'markdown') => {
    if (!list || exporting) return
    const data = {
      name: list.name, date: null, time: null,
      entries: list.entries.map((entry) => ({ title: entry.title, details: [(entry.composers ?? []).join(', '), entry.musical_key].filter(Boolean).join(' · '), comment: entry.comment, placeholder: Boolean(entry.is_placeholder) })),
    }
    setExporting(true)
    setError('')
    try {
      if (format === 'pdf') await downloadSetlistPdf(data)
      else await downloadSetlistMarkdown(data)
    } catch (reason) {
      setError(`Could not export setlist: ${reason instanceof Error ? reason.message : 'Unknown error'}`)
    } finally { setExporting(false) }
  }

  const exportScores = async () => {
    if (!list || exporting) return
    const tunes = list.entries.filter((entry) => !entry.is_placeholder)
    setExporting(true)
    setError('')
    try {
      const { missing } = await downloadSetlistScores(
        list.name,
        tunes.map((entry) => ({ title: entry.title, pdfPath: entry.score_path })),
        async (path) => { try { return await fetchScore(path) } catch { return null } },
      )
      if (missing) setError(`Scores exported, but ${missing} tune${missing === 1 ? '' : 's'} had no PDF that could be included.`)
    } catch (reason) {
      setError(`Could not export scores: ${reason instanceof Error ? reason.message : 'Unknown error'}`)
    } finally { setExporting(false) }
  }

  const download = async (entry: Entry) => {
    if (!entry.score_path || downloading) return
    setDownloading(entry.id)
    setError('')
    try {
      const data = await fetchScore(entry.score_path)
      const extension = scoreExtension(new Uint8Array(await data.slice(0, 16).arrayBuffer()))
      const name = Array.from(entry.title, (char) => char.charCodeAt(0) < 32 ? ' ' : char)
        .join('').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 100) || 'score'
      await exportFile(data, `${name}.${extension}`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The score could not be downloaded.')
    } finally { setDownloading(null) }
  }

  const tuneCount = (list?.entries ?? []).filter((entry) => !entry.is_placeholder).length
  const tuneNumbers = (list?.entries ?? []).reduce<number[]>((numbers, entry) => {
    numbers.push(entry.is_placeholder ? 0 : (numbers.filter(Boolean).length + 1))
    return numbers
  }, [])
  const cueCount = (list?.entries.length ?? 0) - tuneCount

  const playerEntries: PlayerEntry[] = (list?.entries ?? []).map((entry) => {
    const score: PieceScore | null = entry.score_path ? {
      id: entry.id, piece_id: entry.id, pdf_path: entry.score_path, pdf_pages: null, musical_key: entry.musical_key,
      tags: [], instrument: null, lead_sheet: false, position: 0,
    } : null
    const piece: Piece | null = score || entry.is_placeholder === false ? {
      id: entry.id, composer_id: '', title: entry.title, scores: score ? [score] : [], instruments: [], pdf_path: score?.pdf_path ?? null,
      play_progress: 0, difficulty: null, rating: null, notes: null, links: entry.links ?? [],
    } : null
    return { id: entry.id, title: entry.title, subtitle: null, catalogueNumber: null, composers: (entry.composers ?? []).join(', '), comment: entry.comment, piece, scoreId: score?.id ?? null }
  })

  return (
    <section className="panel shared-setlist">
      <div className="shared-setlist-head">
        <div className="shared-setlist-title">
          <div className="shared-setlist-eyebrow">
            <span className="shared-setlist-badge">{MusicIcon} Shared setlist</span>
            {onBackToLibrary && <button type="button" className="link shared-back" onClick={onBackToLibrary}>{ChevronLeftIcon} Library</button>}
          </div>
          <h1>{list?.name ?? 'Shared setlist'}</h1>
          {list && <p className="shared-setlist-meta">
            {tuneCount} {tuneCount === 1 ? 'tune' : 'tunes'}{cueCount > 0 && <> · {cueCount} {cueCount === 1 ? 'break' : 'breaks'}</>}{list.archived && <> · Archived</>}
          </p>}
        </div>
        {list && <button type="button" className="btn primary shared-play" disabled={!list.entries.length} onClick={() => setPlaying(true)}>{PlayIcon} Play</button>}
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      {!list && !error && <p role="status">Loading shared setlist…</p>}
      {list && <>
        {savedAt && <p role="status">Offline – showing the copy saved {new Date(savedAt).toLocaleString()}. Changes need a connection.</p>}
        <div className="shared-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={view === 'list'} onClick={() => setView('list')}>{ListIcon}<span>Setlist</span></button>
          <button type="button" role="tab" aria-selected={view === 'history'} disabled={savedAt !== null} onClick={() => setView('history')}>{HistoryIcon}<span>History</span></button>
          <button type="button" role="tab" aria-selected={view === 'export'} onClick={() => setView('export')}>{DownloadIcon}<span>Export</span></button>
          <button type="button" role="tab" aria-selected={view === 'share'} onClick={() => setView('share')}>{ShareIcon}<span>Share</span></button>
        </div>
        {changedNotice && (
          <p className="shared-setlist-changed" role="status">
            The setlist was changed by someone else and has been updated.{' '}
            <button type="button" className="link" onClick={() => setChangedNotice(false)}>Dismiss</button>
          </p>
        )}
        {view === 'share' && (
          <div className="shared-setlist-share">
            <p>Show this QR code or copy the link to share the setlist with someone else.</p>
            <ShareQr url={shareUrl} />
            <input aria-label="Share link" readOnly value={shareUrl} onFocus={(event) => event.currentTarget.select()} />{' '}
            <button type="button" className="btn" onClick={() => void copyLink()}>{copied ? 'Copied' : 'Copy link'}</button>
          </div>
        )}
        {view === 'export' && (
          <div className="shared-export-actions">
            <button type="button" className="btn shared-export-btn" disabled={exporting || !list.entries.length} onClick={() => void exportSetlist('pdf')}>
              <strong>Export PDF</strong><span>Printable setlist with notes</span>
            </button>
            <button type="button" className="btn shared-export-btn" disabled={exporting || !list.entries.length} onClick={() => void exportSetlist('markdown')}>
              <strong>Export Markdown</strong><span>Plain text setlist with notes</span>
            </button>
            <button type="button" className="btn shared-export-btn" disabled={exporting || !list.entries.some((entry) => entry.score_path)} onClick={() => void exportScores()}>
              <strong>Export scores (ZIP)</strong><span>All selected scores, in setlist order</span>
            </button>
            {exporting && <p role="status">Preparing export…</p>}
          </div>
        )}
        {view === 'history' && <SharedSetlistHistory token={token} disabled={list.archived || busy}
          onRestored={async () => { if (await load()) setView('list') }} />}
        {view === 'list' && <>
        {list.archived && <p>This setlist is archived and cannot be edited.</p>}
        <ol className="shared-setlist-entries" ref={listRef}>
          {list.entries.map((entry, index) => (
            <li key={entry.id} className={[dragging.draggingRow === index ? 'dragging' : '', entry.is_placeholder ? 'cue' : ''].filter(Boolean).join(' ') || undefined} style={dragging.rowStyle(index)}>
              <div className="shared-tune-head">
                <button type="button" className="setlist-drag-handle" aria-label={`Reorder ${entry.title}`} disabled={!reorderable}
                  aria-keyshortcuts="ArrowUp ArrowDown" title="Drag or use arrow keys to reorder"
                  onKeyDown={(event) => {
                    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
                    event.preventDefault()
                    const target = index + (event.key === 'ArrowUp' ? -1 : 1)
                    if (target >= 0 && target < list.entries.length) moveByKey(index, target - index)
                  }} {...dragging.handleProps(index)}>{GripIcon}</button>
                <span className="shared-tune-num" aria-hidden="true">{entry.is_placeholder ? PauseIcon : tuneNumbers[index]}</span>
                <div className="shared-tune-main">
                  <strong className="shared-tune-title">{entry.title}</strong>
                  {entry.composers && entry.composers.length > 0 && <span className="shared-tune-composers">{entry.composers.join(', ')}</span>}
                </div>
                {entry.musical_key && <span className="shared-tune-key">{entry.musical_key}</span>}
                <div className="shared-tune-actions">
                  {entry.is_placeholder && <button type="button" className="link" aria-label={`Rename ${entry.title}`} disabled={busy || list.archived}
                    onClick={() => {
                      const value = window.prompt('Rename placeholder', entry.title)?.trim()
                      if (value && value !== entry.title) void edit({ action: 'rename', entry_id: entry.id, value })
                    }}>Rename</button>}
                  {entry.score_path && <button type="button" className="icon-btn shared-download" disabled={downloading !== null}
                    aria-label={downloading === entry.id ? `Downloading score for ${entry.title}` : `Download score for ${entry.title}`}
                    title={downloading === entry.id ? 'Downloading score…' : 'Download score'}
                    onClick={() => void download(entry)}>{DownloadIcon}</button>}
                  <button type="button" className="icon-btn shared-move" aria-label={`Move ${entry.title} up`} title="Move up" disabled={busy || list.archived || index === 0}
                    onClick={() => void edit({ action: 'swap', entry_id: entry.id, other_id: list.entries[index - 1].id })}>{ArrowUpIcon}</button>
                  <button type="button" className="icon-btn shared-move" aria-label={`Move ${entry.title} down`} title="Move down" disabled={busy || list.archived || index === list.entries.length - 1}
                    onClick={() => void edit({ action: 'swap', entry_id: entry.id, other_id: list.entries[index + 1].id })}>{ArrowDownIcon}</button>
                  <DeleteButton label={`Remove ${entry.title}`} title="Remove from setlist" disabled={busy || list.archived}
                    onClick={() => { if (window.confirm(`Remove "${entry.title}" from the setlist? You can undo this in History.`)) void edit({ action: 'remove', entry_id: entry.id }) }} />
                </div>
              </div>
              {(entry.links ?? []).length > 0 && <SharedLinks entry={entry} token={token} />}
              <SetlistComment className="shared-tune-note" title={entry.title} comment={entry.comment} disabled={busy || list.archived}
                onSave={(value) => void edit({ action: 'comment', entry_id: entry.id, value })} />
            </li>
          ))}
        </ol>
        <form className="shared-add-cue" onSubmit={addPlaceholder}>
          <label>Placeholder<input placeholder="Break, announcement, encore…" value={placeholder} onChange={(event) => setPlaceholder(event.target.value)} /></label>
          <button type="submit" className="btn" disabled={busy || list.archived || !placeholder.trim()}>{PlusIcon} Add placeholder</button>
        </form>
        <button type="button" className="link shared-refresh" disabled={busy} onClick={() => void load()}>Refresh</button>
        </>}
      </>}
      {playing && list && (
        <SetlistPlayer name={list.name} entries={playerEntries} pdfUrl={scoreUrl}
          editable={!list.archived} saveError={error}
          onSaveComment={(entryId, value) => void edit({ action: 'comment', entry_id: entryId, value })}
          onClose={() => setPlaying(false)} />
      )}
    </section>
  )
}
