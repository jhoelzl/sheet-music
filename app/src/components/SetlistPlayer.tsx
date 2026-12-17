import { useEffect, useRef, useState } from 'react'
import type { TouchEvent } from 'react'
import { createPortal } from 'react-dom'
import type { Piece, PieceScore } from '../supabase'
import { scoreLabel } from '../lib/scores'
import { videosForPiece } from '../lib/videos'
import { PdfViewer } from './PdfViewer'
import { SetlistComment } from './SetlistComment'
import { VideoFeed } from './VideoFeed'
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon, PauseIcon } from './icons'

export type PlayerEntry = {
  id: string
  title: string
  subtitle: string | null
  catalogueNumber: string | null
  composers: string
  comment: string | null
  piece: Piece | null
  /** Score pre-selected for this entry in the setlist, if any. */
  scoreId?: string | null
}

export type NotesMode = 'top' | 'left' | 'right' | 'bottom' | 'off'
const NOTES_MODES: { value: NotesMode; label: string }[] = [
  { value: 'top', label: 'Top' },
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
  { value: 'bottom', label: 'Bottom' },
  { value: 'off', label: 'Hidden' },
]
const NOTES_STORAGE_KEY = 'sm:player-notes'
type SwipeStart = { x: number; y: number; touchId: number; entryId: string; scoreId: string | null; scroll: HTMLElement }

/**
 * Live mode: one score at a time, full screen, with the next tune one tap away.
 * Placeholders (breaks, announcements) show as cue cards so the running order
 * stays complete on stage.
 */
export function SetlistPlayer({ name, entries, pdfUrl, onClose, onPages, editable = false, saveError, onSaveComment }: {
  name: string
  entries: PlayerEntry[]
  pdfUrl: (score: PieceScore) => Promise<string | null>
  onClose: () => void
  onPages?: (p: Piece, score: PieceScore, pages: number) => void
  editable?: boolean
  saveError?: string
  onSaveComment?: (entryId: string, value: string | null) => void
}) {
  const [index, setIndex] = useState(0)
  const [showScreenReminder, setShowScreenReminder] = useState(true)
  // Which score of the current tune is on stage. Switching tunes resets it to the
  // score pre-selected for the entry, because the chosen id no longer matches.
  const [chosenScoreId, setChosenScoreId] = useState<string | null>(null)
  // Where the current tune's notes are shown: top, left, right, in the footer
  // (default), or hidden. Remembered across sessions. 'footer'/'side' are the
  // values used before left/right were split out.
  const [notesMode, setNotesMode] = useState<NotesMode>(() => {
    const stored = localStorage.getItem(NOTES_STORAGE_KEY)
    if (stored === 'footer') return 'bottom'
    if (stored === 'side') return 'right'
    return NOTES_MODES.some((mode) => mode.value === stored) ? stored as NotesMode : 'bottom'
  })
  const changeNotesMode = (mode: NotesMode) => { setNotesMode(mode); localStorage.setItem(NOTES_STORAGE_KEY, mode) }
  // The signed URL and any failure belong to a specific score, so a stale result
  // for a previous score is ignored instead of cleared when the score changes.
  const [signed, setSigned] = useState<{ id: string; url: string } | null>(null)
  const [failure, setFailure] = useState<{ id: string; message: string } | null>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const swipeStart = useRef<SwipeStart | null>(null)
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose }, [onClose])
  const current = entries[index] ?? null
  const piece = current?.piece ?? null
  const scores = piece?.scores ?? []
  const videos = piece ? videosForPiece(piece, current?.composers ?? '') : []
  const score = scores.find((item) => item.id === chosenScoreId)
    ?? scores.find((item) => item.id === current?.scoreId)
    ?? scores[0] ?? null
  const scoreId = score?.id ?? null
  const pdfPath = score?.pdf_path ?? null
  const notes = current?.comment ?? null
  const hasNotes = Boolean(piece) && Boolean(notes)
  const panelMode = notesMode === 'top' || notesMode === 'left' || notesMode === 'right'
  const showNotesPanel = Boolean(piece) && panelMode && (hasNotes || editable)
  const showFooterNotes = Boolean(piece) && notesMode === 'bottom' && (hasNotes || editable)
  const scoreRef = useRef<PieceScore | null>(score)
  useEffect(() => { scoreRef.current = score }, [score])
  const pdfUrlRef = useRef(pdfUrl)
  useEffect(() => { pdfUrlRef.current = pdfUrl }, [pdfUrl])
  const last = entries.length - 1
  const go = (next: number) => setIndex(Math.max(0, Math.min(next, last)))
  const url = signed && signed.id === scoreId ? signed.url : null
  const error = failure && failure.id === scoreId ? failure.message : ''
  const startSwipe = (event: TouchEvent<HTMLDivElement>) => {
    swipeStart.current = null
    if (!current || event.touches.length !== 1 || !(event.target instanceof Element) ||
        (window.visualViewport?.scale ?? 1) > 1) return
    const scroll = event.target.closest<HTMLElement>('.pdf-scroll, .player-cue')
    if (scroll?.classList.contains('player-cue') && event.target.closest('textarea, input, select, button, a')) return
    if (!scroll || !event.currentTarget.contains(scroll) || scroll.scrollWidth > scroll.clientWidth + 1) return
    const touch = event.touches[0]
    swipeStart.current = { x: touch.clientX, y: touch.clientY, touchId: touch.identifier, entryId: current.id, scoreId, scroll }
  }
  const endSwipe = (event: TouchEvent<HTMLDivElement>) => {
    const start = swipeStart.current
    swipeStart.current = null
    if (!start || !current || current.id !== start.entryId || scoreId !== start.scoreId ||
        event.touches.length || !start.scroll.isConnected || start.scroll.scrollWidth > start.scroll.clientWidth + 1 ||
        (window.visualViewport?.scale ?? 1) > 1) return
    const touch = Array.from(event.changedTouches).find((item) => item.identifier === start.touchId)
    if (!touch) return
    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (Math.abs(dx) < 80 || Math.abs(dx) <= Math.abs(dy) * 1.5) return
    go(index + (dx < 0 ? 1 : -1))
  }

  // Sign the score on stage; reload it whenever the score or tune changes.
  useEffect(() => {
    if (!scoreId || !pdfPath) return
    let active = true
    void (async () => {
      try {
        const next = await pdfUrlRef.current(scoreRef.current!)
        if (!active) return
        if (!next) throw new Error('This tune has no score attached.')
        setSigned({ id: scoreId, url: next })
      } catch (reason) {
        if (active) setFailure({ id: scoreId, message: reason instanceof Error ? reason.message : 'Could not open this score.' })
      }
    })()
    return () => { active = false }
  }, [scoreId, pdfPath])

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialogRef.current?.focus()
    return () => {
      document.body.style.overflow = previousOverflow
      previousFocus?.focus()
    }
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight')
        && target?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (event.key === 'Escape' && target?.closest('textarea, [contenteditable="true"]')) return
      if (event.key === 'Escape') { event.preventDefault(); closeRef.current() }
      else if (event.key === 'ArrowRight') { event.preventDefault(); setIndex((i) => Math.min(i + 1, last)) }
      else if (event.key === 'ArrowLeft') { event.preventDefault(); setIndex((i) => Math.max(i - 1, 0)) }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [last])

  if (!current) return null
  return createPortal(
    <div ref={dialogRef} className="player" role="dialog" aria-modal="true" aria-label={`Live mode: ${name}`} tabIndex={-1}
      onTouchStart={startSwipe} onTouchMove={(event) => { if (event.touches.length !== 1) swipeStart.current = null }}
      onTouchEnd={endSwipe} onTouchCancel={() => { swipeStart.current = null }}>
      <header className="player-head">
        <button type="button" className="btn player-exit" onClick={onClose}>{CloseIcon} Exit</button>
        <div className="player-heading">
          <strong>{name}</strong>
          <span aria-live="polite">Tune {index + 1} of {entries.length}</span>
        </div>
        <label className="player-jump">Jump to
          <select aria-label="Jump to tune" value={index} onChange={(event) => go(Number(event.target.value))}>
            {entries.map((entry, position) => (
              <option key={entry.id} value={position}>
                {position + 1}. {entry.title}{entry.piece && [entry.catalogueNumber, entry.subtitle].filter(Boolean).length
                  ? ` · ${[entry.catalogueNumber, entry.subtitle].filter(Boolean).join(' · ')}`
                  : ''}
              </option>
            ))}
          </select>
        </label>
        {scores.length > 1 && (
          <label className="player-jump player-score">Score
            <select aria-label="Choose score" value={score?.id ?? ''} onChange={(event) => setChosenScoreId(event.target.value)}>
              {scores.map((item) => <option key={item.id} value={item.id}>{scoreLabel(item)}</option>)}
            </select>
          </label>
        )}
        <label className="player-jump player-notes">Notes
          <select aria-label="Notes position" value={notesMode} onChange={(event) => changeNotesMode(event.target.value as NotesMode)}>
            {NOTES_MODES.map((mode) => <option key={mode.value} value={mode.value}>{mode.label}</option>)}
          </select>
        </label>
      </header>
      {showScreenReminder && (
        <div className="player-screen-reminder" role="note" aria-label="Screen lock reminder">
          <span><strong>Keep your screen on:</strong> On iPhone or iPad, set Auto-Lock to Never in Settings → Display &amp; Brightness before playing.</span>
          <button type="button" className="btn" aria-label="Dismiss screen lock reminder" onClick={() => setShowScreenReminder(false)}>Dismiss</button>
        </div>
      )}
      <div className={`player-body${showNotesPanel ? ` notes-${notesMode}` : ''}`}>
        {saveError && <p className="player-message" role="alert">{saveError}</p>}
        <div className="player-main">
          {error ? (
            <p className="player-message" role="alert">{error}</p>
          ) : piece && !score ? (
            videos.length > 0 ? (
              <div className="player-videos">
                <div className="player-videos-heading">
                  <h3>{current.title}</h3>
                  <p>No score attached. Choose a linked video instead.</p>
                </div>
                <VideoFeed videos={videos} />
              </div>
            ) : (
              <div className="player-cue">
                <span className="setlist-marker" aria-hidden="true">{PauseIcon}</span>
                <h3>{current.title}</h3>
                <p>No score or video attached to this tune.</p>
              </div>
            )
          ) : piece && score ? (
            url ? <PdfViewer key={url} url={url} playerZoom onLoad={(pages) => onPages?.(piece, score, pages)} />
              : <p className="player-message" role="status">Opening score…</p>
          ) : (
            <div className="player-cue">
              <span className="setlist-marker" aria-hidden="true">{PauseIcon}</span>
              <h3>{current.title}</h3>
              {current.comment || editable
                ? <SetlistComment comment={current.comment} title={current.title} disabled={!editable}
                    className="player-note"
                    onSave={(value) => onSaveComment?.(current.id, value)} />
                : <p>No notes for this slot.</p>}
            </div>
          )}
        </div>
        {showNotesPanel && (
          <aside className="player-side" aria-label="Tune notes">
            <span className="player-side-title">Notes</span>
            <SetlistComment comment={notes} title={current.title} disabled={!editable}
              className="player-note"
              onSave={(value) => onSaveComment?.(current.id, value)} />
          </aside>
        )}
      </div>
      <footer className="player-foot">
        <button type="button" className="btn player-step" aria-label="Previous tune" title="Previous tune (←)" disabled={index === 0} onClick={() => go(index - 1)}>{ChevronLeftIcon} Previous</button>
        <div className="player-current">
          <strong>{current.title}</strong>
          {current.composers && <span>{current.composers}{[current.catalogueNumber, current.subtitle].filter(Boolean).length ? ` · ${[current.catalogueNumber, current.subtitle].filter(Boolean).join(' · ')}` : ''}</span>}
          {showFooterNotes && (notes || editable) && <SetlistComment comment={notes} title={current.title} disabled={!editable}
            className="player-comment"
            onSave={(value) => onSaveComment?.(current.id, value)} />}
        </div>
        <button type="button" className="btn primary player-step" aria-label="Next tune" title="Next tune (→)" disabled={index === last} onClick={() => go(index + 1)}>Next {ChevronRightIcon}</button>
      </footer>
    </div>,
    document.body,
  )
}
