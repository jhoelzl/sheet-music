import { useEffect, useRef } from 'react'
import type { Piece } from '../supabase'
import type { Library } from '../hooks/useLibrary'
import { practicedText } from '../lib/dates'
import { backingTrackLabel, isBackingTrack, LINK_TYPES, linkLabel, safeUrl } from '../lib/links'
import { STATUSES, statusOf, statusPatch } from '../lib/status'
import { DeleteButton } from './DeleteButton'
import { EditDeleteButtons, PieceTitle, PracticeButton } from './PieceParts'
import { PieceScores } from './PieceScores'
import { ComposerPicker } from './ComposerPicker'
import { Rating } from './Rating'
import { TagInput } from './TagInput'
import { AddToSetlists } from './AddToSetlists'
import { EditIcon } from './icons'
import { LinkGroups } from './LinkGroups'

export function PieceCard({ lib, p }: { lib: Library; p: Piece }) {
  const status = statusOf(p)
  const attemptedTitles = useRef(new Set<string>())
  const lookupRef = useRef(lib.lookupLinkTitle)
  useEffect(() => { lookupRef.current = lib.lookupLinkTitle }, [lib.lookupLinkTitle])
  useEffect(() => {
    for (const link of p.links ?? []) {
      if (link.title?.trim() || (link.type !== 'youtube' && link.type !== 'spotify') || attemptedTitles.current.has(link.url)) continue
      attemptedTitles.current.add(link.url)
      void lookupRef.current(p, link)
    }
  }, [p])
  return (
    <article className="piece">
      <div className="piece-head">
        <div className="piece-titleline">
          <PieceTitle lib={lib} p={p} />
          {p.pdf_pages ? <span className="page-count" title="Pages in the score">{p.pdf_pages} {p.pdf_pages === 1 ? 'page' : 'pages'}</span> : null}
        </div>
        <div className="piece-actions">
          <EditDeleteButtons lib={lib} p={p} />
        </div>
      </div>
      <div className="piece-meta-row">
        <div className="piece-composer-group">
          <span>Composers</span>
          <ComposerPicker composers={lib.composers} selectedIds={lib.composerIdsOf(p)}
            label={`Composers for ${p.title}`} requireOne onChange={(ids) => lib.setPieceComposers(p, ids)} />
        </div>
        <div className="piece-composer-group">
          <span>Setlists</span>
          <AddToSetlists piece={p} />
        </div>
        <label className="piece-detail-field">Catalogue no.
          <input aria-label={`Catalogue number for ${p.title}`} placeholder="BWV, K., Op., etc." defaultValue={p.catalogue_number ?? ''} onBlur={(e) => {
            const catalogueNumber = e.target.value.trim()
            if (catalogueNumber !== (p.catalogue_number ?? '')) lib.update(p, { catalogue_number: catalogueNumber || null })
          }} />
        </label>
        <label className="piece-detail-field">Subtitle
          <input aria-label={`Subtitle for ${p.title}`} defaultValue={p.subtitle ?? ''} onBlur={(e) => {
            const subtitle = e.target.value.trim()
            if (subtitle !== (p.subtitle ?? '')) lib.update(p, { subtitle: subtitle || null })
          }} />
        </label>
        <TagInput tags={p.tags ?? []} suggestions={lib.allTags} label={`Tags for ${p.title}`} onChange={(tags) => lib.update(p, { tags })} />
        <input className="notes" aria-label={`Notes for ${p.title}`} defaultValue={p.notes ?? ''} onBlur={(e) => { if (e.target.value !== (p.notes ?? '')) lib.update(p, { notes: e.target.value }) }} />
      </div>
      <PieceScores lib={lib} p={p} />
      <div className="piece-row piece-practice-row">
        <div className={`progress s${status}`}>
          <input type="range" min={0} max={STATUSES.length - 1} step={1} value={STATUSES.findIndex((s) => s.value === status)}
            aria-label={`Progress for ${p.title}`}
            aria-valuetext={STATUSES.find((s) => s.value === status)?.label}
            onChange={(e) => { const next = STATUSES[Number(e.target.value)].value; if (next !== status) lib.update(p, statusPatch(next)) }} />
          <div className="progress-labels" aria-hidden="true">
            {STATUSES.map((st) => (
              <button key={st.value} type="button" tabIndex={-1} className={status === st.value ? 'on' : ''} title={st.label}
                onClick={() => { if (status !== st.value) lib.update(p, statusPatch(st.value)) }}>{st.short}</button>
            ))}
          </div>
        </div>
      </div>
      <div className="piece-row piece-foot">
        <div className="piece-link-area">
          <LinkGroups title={p.title} links={p.links ?? []} renderLink={(link, links) => {
            const href = safeUrl(link.url)
            if (!href) return null
            const label = linkLabel(link, links)
            const backing = isBackingTrack(link)
            const display = backing ? backingTrackLabel(link, links) : label
            const destination = backing ? 'Listen' : 'Backing tracks'
            return (
              <span className={`link-chip ${link.type}`}>
                <a href={href} target="_blank" rel="noopener noreferrer" title={label} aria-label={label}>{LINK_TYPES[link.type].glyph}<span>{display}</span></a>
                <button type="button" className="icon-btn compact link-title-edit" aria-label={`Edit ${label} link title for ${p.title}`}
                  title="Edit link title" onClick={() => {
                    const title = window.prompt('Link title', link.title ?? '')
                    if (title !== null) void lib.setLinkTitle(p, link, title)
                  }}>{EditIcon}</button>
                <button type="button" className="link-category-edit" aria-label={`Move ${label} to ${destination}`}
                  title={`Move to ${destination}`} onClick={() => void lib.setLinkKind(p, link, backing ? 'recording' : 'backing')}>
                  Move
                </button>
                <DeleteButton compact label={`Delete ${label} link from ${p.title}`} onClick={() => lib.removeLink(p, link)} />
              </span>
            )
          }} />
          <div className="links">
          {lib.openLink === p.id ? (
            <input className="link-input" autoFocus type="url" aria-label={`Add link for ${p.title}`} placeholder="Paste a YouTube, Spotify, Instagram or other link"
              onBlur={(e) => void lib.addLink(p, e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = ''; e.currentTarget.blur() } }} />
          ) : (
            <button className="add-link" title="Add a YouTube, Spotify, Instagram or other link" onClick={() => lib.setOpenLink(p.id)}>+ Link</button>
          )}
          <PracticeButton lib={lib} p={p} long />
          {p.last_practiced && <span className="practiced-text">{practicedText(p.last_practiced)}</span>}
          </div>
        </div>
        <div className="meters">
          <div className="meter"><span>Difficulty</span><Rating label="Difficulty" glyph="●" value={p.difficulty} onChange={(n) => lib.update(p, { difficulty: n })} /></div>
          <div className="meter stars"><span>Rating</span><Rating label="Rating" glyph="★" value={p.rating} onChange={(n) => lib.update(p, { rating: n })} /></div>
        </div>
      </div>
    </article>
  )
}
